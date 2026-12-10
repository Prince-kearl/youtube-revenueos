#!/usr/bin/env bash
# Nightly production database backup (.github/workflows/database-backup.yml). See
# docs/DATABASE_BACKUPS.md.
#
#   1. Dumps the database with the Supabase CLI — roles.sql, schema.sql, data.sql: the set Supabase
#      documents for restoring into a new project — and, best effort, a complete pg_dump of the
#      public, auth and storage schemas (full.dump). Production is only READ.
#   2. Encrypts the dump to the backup PUBLIC key (.github/backup/backup-public-key.asc; only the
#      owner's offline private key decrypts it) and, for this run's test only, to a throwaway key
#      made here and destroyed when the script ends. The unencrypted dump is then destroyed.
#   3. Proves the ENCRYPTED file restores: decrypts it with the throwaway key, checks every file
#      against its recorded checksum, restores it into a disposable local Supabase database on this
#      runner (never production, never staging) and checks row counts, schema objects (functions,
#      triggers, policies, constraints, indexes, views, grants, RLS), foreign keys and that the
#      app's roles can query it.
#   4. Writes manifest.json: non-sensitive metadata only (no counts, no data, no credentials).
#
# Output (in <output dir>): <name>.tar.gz.gpg, its .sha256, and manifest.json. If the restore check
# fails the encrypted file is still kept — marked failed in the manifest — and the script exits
# non-zero so the run fails and is reported. Nothing unencrypted ever leaves this script.
#
# THIS REPOSITORY IS PUBLIC, and so are its workflow logs: nothing here may print the connection
# string, any data, or even row counts. Production errors are reported by their type only.
#
# usage: DATABASE_URL=... bash scripts/db-backup/backup.sh <output dir>
set -euo pipefail
set +x # never trace: commands here carry the connection string
umask 077

OUT_DIR="${1:?usage: backup.sh <output dir>}"
if [ -z "${DATABASE_URL:-}" ]; then
  echo "::error::The PRODUCTION_DATABASE_URL secret is not set. See docs/DATABASE_BACKUPS.md."
  exit 1
fi
# GitHub already hides the secret itself; also hide its parts (user, password, host), which could
# otherwise appear on their own in an error message.
# (Not for the restore drill's local database, whose well-known parts would mask half the log.)
if [ -n "${GITHUB_ACTIONS:-}" ] && [[ "$DATABASE_URL" =~ ^[a-z]+://([^:@/]+)(:([^@]*))?@([^:/?]+) ]] &&
  [ "${BASH_REMATCH[4]}" != "127.0.0.1" ] && [ "${BASH_REMATCH[4]}" != "localhost" ]; then
  for part in "${BASH_REMATCH[1]}" "${BASH_REMATCH[3]}" "${BASH_REMATCH[4]}"; do
    [ -n "$part" ] && echo "::add-mask::$part"
  done
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PUBLIC_KEY="$REPO_ROOT/.github/backup/backup-public-key.asc"
PG_IMAGE="postgres:17"
LOCAL_DB="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
STAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"
NAME="tubify-db-$STAMP"
WORK="$(mktemp -d)"
VERIFY_DIR="$(mktemp -d)"
EPHEMERAL="$(mktemp -d)" # GNUPGHOME of the throwaway key
mkdir -p "$OUT_DIR" "$WORK/$NAME/supabase"
DUMP="$WORK/$NAME"
ENC="$OUT_DIR/$NAME.tar.gz.gpg"

# sanitize, local_tail, is_public_key_encrypted, is_encrypted_to, compare_counts, compare_catalogs,
# roles_unexpected_errors, write_manifest
# shellcheck source=scripts/db-backup/lib.sh
. "$REPO_ROOT/scripts/db-backup/lib.sh"

# What the manifest reports; updated as the run goes.
declare -A M=(
  [backup_id]="$NAME" [taken_utc]="$STAMP" [commit_sha]="${GITHUB_SHA:-local}" [run_id]="${GITHUB_RUN_ID:-local}"
  [postgres_client_image]="$PG_IMAGE" [restore_result]="not run" [decryption]="not run" [warnings]=""
)
warn() {
  echo "::warning::$*"
  M[warnings]="${M[warnings]:+${M[warnings]}; }$*"
}
fail() {
  echo "::error::$*"
  M[restore_detail]="$*"
  exit 1
}
step() { echo "==> $*"; }
exec 3>&1 # progress notes from inside captured commands (retry) go to the log, not into results

cleanup() {
  local status=$?
  set +e
  # Unencrypted data never outlives the script, whatever happened.
  find "$WORK" -type f -exec shred -u {} + 2>/dev/null
  rm -rf "$WORK"
  GNUPGHOME="$EPHEMERAL" gpgconf --kill all >/dev/null 2>&1
  find "$EPHEMERAL" -type f -exec shred -u {} + 2>/dev/null
  rm -rf "$EPHEMERAL"
  # The disposable database holds a restored copy: delete its containers AND volumes.
  if [ -d "$VERIFY_DIR/supabase" ]; then
    (cd "$VERIFY_DIR" && supabase stop --no-backup >/dev/null 2>&1)
  fi
  rm -rf "$VERIFY_DIR"
  # The manifest is written whenever an encrypted backup exists, passed or not.
  if [ -f "$ENC" ]; then
    if [ "$status" -ne 0 ] && [ "${M[restore_result]}" != "passed" ]; then M[restore_result]="failed"; fi
    local args=() k
    for k in "${!M[@]}"; do args+=("$k=${M[$k]}"); done
    write_manifest "$OUT_DIR/manifest.json" "${args[@]}" || echo "::error::Could not write manifest.json"
    {
      echo "encrypted=true"
      echo "verified=$([ "${M[restore_result]}" = "passed" ] && echo true || echo false)"
      echo "backup_name=$NAME"
    } >>"${GITHUB_OUTPUT:-/dev/null}"
  fi
  exit "$status"
}
trap cleanup EXIT

# Retries a read-only production command (network hiccups): 3 attempts, 20 s then 40 s apart.
retry() {
  local n=1
  until "$@"; do
    [ "$n" -ge 3 ] && return 1
    echo "    attempt $n failed; retrying in $((n * 20)) s" >&3
    sleep $((n * 20))
    n=$((n + 1))
  done
}

# psql / pg_dump 17 from the official image (the database is Postgres 17). The production
# connection string is passed in the environment, never on a command line. It runs as this
# script's user, so the files it writes (full.dump) can be shredded afterwards.
pg() {
  docker run --rm --network host --user "$(id -u):$(id -g)" -e DATABASE_URL -e PGCONNECT_TIMEOUT=30 \
    -v "$WORK:/work" "$PG_IMAGE" "$@"
}
# A query against production ($1) or the disposable database (LOCAL): unaligned "a|b" rows.
q() {
  if [ "$1" = "LOCAL" ]; then
    docker run --rm --network host "$PG_IMAGE" \
      psql "$LOCAL_DB" -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -c "set search_path = pg_catalog; $2"
  else
    pg sh -c 'psql "$DATABASE_URL" -X -q -A -t -F "|" -v ON_ERROR_STOP=1 -c "set search_path = pg_catalog; $0"' "$2"
  fi
}

# Exact row counts of every table in public, and of auth.users and auth.identities.
COUNT_SQL="select table_schema || '.' || table_name,
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
  from information_schema.tables
  where table_type = 'BASE TABLE'
    and (table_schema = 'public' or (table_schema = 'auth' and table_name in ('users', 'identities')))
  order by 1"

# The app's schema objects, by name: what the restored copy must have exactly as production does.
CATALOG_SQL="
select 'function ' || p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
union all select 'policy ' || schemaname || '.' || tablename || '.' || policyname from pg_policies where schemaname = 'public'
union all select 'trigger ' || t.tgrelid::regclass::text || '.' || t.tgname from pg_trigger t
  join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
  join pg_proc f on f.oid = t.tgfoid join pg_namespace fn on fn.oid = f.pronamespace
  where not t.tgisinternal and (n.nspname = 'public' or fn.nspname = 'public')
union all select 'constraint ' || k.conrelid::regclass::text || '.' || k.conname || ' ' || k.contype::text from pg_constraint k
  join pg_namespace n on n.oid = k.connamespace where n.nspname = 'public' and k.conrelid <> 0
union all select 'index ' || schemaname || '.' || indexname from pg_indexes where schemaname = 'public'
union all select 'view ' || schemaname || '.' || viewname from pg_views where schemaname = 'public'
union all select 'rls ' || c.oid::regclass::text || ' ' || c.relrowsecurity::text || ' ' || c.relforcerowsecurity::text from pg_class c
  join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p')
union all select 'sequence ' || sequence_schema || '.' || sequence_name from information_schema.sequences where sequence_schema = 'public'
union all select 'type ' || t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public' and t.typtype in ('e', 'd', 'c') and not exists (select 1 from pg_class c where c.reltype = t.oid and c.relkind <> 'c')
order by 1"

# Privileges of the API roles on the app's tables, columns and functions. A restore must not widen
# them: Revenue Visibility relies on column privileges being exactly as production has them.
GRANTS_SQL="
select 'table ' || c.oid::regclass::text || ' ' || coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's' else 'r' end::\"char\", c.relowner))) a
  left join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and coalesce(r.rolname, 'PUBLIC') in ('anon', 'authenticated', 'service_role', 'PUBLIC')
union all select 'column ' || c.oid::regclass::text || '.' || at.attname || ' ' || coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type
  from pg_attribute at join pg_class c on c.oid = at.attrelid join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(at.attacl) a left join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and at.attnum > 0 and not at.attisdropped and at.attacl is not null
    and coalesce(r.rolname, 'PUBLIC') in ('anon', 'authenticated', 'service_role', 'PUBLIC')
union all select 'execute ' || p.oid::regprocedure::text || ' ' || coalesce(r.rolname, 'PUBLIC') from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  left join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and a.privilege_type = 'EXECUTE' and coalesce(r.rolname, 'PUBLIC') in ('anon', 'authenticated', 'service_role', 'PUBLIC')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
order by 1"

# Triggers the app put on Supabase's own tables (on auth.users: the signup trigger that creates a
# profile and workspace, the admin directory sync). The Supabase CLI's schema dump covers the
# public schema only, so without these a restored project would silently stop creating profiles.
# Saved as re-runnable CREATE OR REPLACE TRIGGER statements (definitions only, never data).
APP_TRIGGERS_SQL="select replace(pg_get_triggerdef(t.oid), 'CREATE TRIGGER ', 'CREATE OR REPLACE TRIGGER ') || ';'
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
  join pg_proc f on f.oid = t.tgfoid join pg_namespace fn on fn.oid = f.pronamespace
  where not t.tgisinternal and t.tgconstraint = 0 and n.nspname <> 'public' and fn.nspname = 'public'
order by 1"

# Default privileges of postgres (what new objects are granted). Compared, but only warned about:
# the restore deliberately switches Supabase's grant-everything defaults off (restore_prelude_sql).
DEFAULT_ACL_SQL="select 'default ' || coalesce(n.nspname, '*') || ' ' || d.defaclobjtype::text || ' ' || coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type
  from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace join pg_roles o on o.oid = d.defaclrole
  cross join lateral aclexplode(d.defaclacl) a left join pg_roles r on r.oid = a.grantee
  where o.rolname = 'postgres'
order by 1"

# Storage's row-level security policies (who may read which uploaded file). Checked, but only
# warned about: Supabase manages the storage schema, and a new project re-creates its own.
STORAGE_POLICY_SQL="select policyname || ' ' || cmd from pg_policies where schemaname = 'storage' order by 1"

# One query per foreign key in public, each printing the key's name if any row points at nothing.
# The data is loaded with triggers (and so foreign-key checks) off, as Supabase documents; this
# checks every relationship afterwards.
FK_SQL="select format('select %L where exists (select 1 from only %s c where %s and not exists (select 1 from only %s p where %s))',
    k.conrelid::regclass::text || '.' || k.conname, k.conrelid::regclass, string_agg(format('c.%I is not null', a.attname), ' and '),
    k.confrelid::regclass, string_agg(format('p.%I = c.%I', af.attname, a.attname), ' and '))
  from pg_constraint k join pg_namespace n on n.oid = k.connamespace
  cross join lateral unnest(k.conkey, k.confkey) as u(ck, fk)
  join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.ck
  join pg_attribute af on af.attrelid = k.confrelid and af.attnum = u.fk
  where k.contype = 'f' and n.nspname = 'public'
  group by k.oid, k.conname, k.conrelid, k.confrelid
\\gexec"

# ---- 1. dump (read-only) ----------------------------------------------------------------------
step "Reading production's version, row counts and schema objects"
M[database_version]="$(retry q PROD "select current_setting('server_version')" 2>"$WORK/err.txt")" ||
  fail "Could not connect to production: $(sanitize "$WORK/err.txt")"
M[database_version]="Postgres ${M[database_version]%% *}"
M[supabase_cli]="$(supabase --version 2>/dev/null | head -1)"
echo "    production: ${M[database_version]}; Supabase CLI ${M[supabase_cli]}"
retry q PROD "$COUNT_SQL" >"$WORK/counts-before.tsv" 2>"$WORK/err.txt" ||
  fail "Could not count production rows: $(sanitize "$WORK/err.txt")"
retry q PROD "$CATALOG_SQL" >"$WORK/catalog-prod.txt" 2>"$WORK/err.txt" ||
  fail "Could not read production's schema objects: $(sanitize "$WORK/err.txt")"
retry q PROD "$GRANTS_SQL" >"$WORK/grants-prod.txt" 2>"$WORK/err.txt" ||
  fail "Could not read production's grants: $(sanitize "$WORK/err.txt")"
retry q PROD "select extname from pg_extension order by 1" >"$WORK/extensions-prod.txt" 2>"$WORK/err.txt" ||
  fail "Could not read production's extensions: $(sanitize "$WORK/err.txt")"
retry q PROD "$DEFAULT_ACL_SQL" >"$WORK/default-acl-prod.txt" 2>"$WORK/err.txt" ||
  fail "Could not read production's default privileges: $(sanitize "$WORK/err.txt")"
retry q PROD "$STORAGE_POLICY_SQL" >"$WORK/storage-policies-prod.txt" 2>"$WORK/err.txt" ||
  fail "Could not read production's Storage policies: $(sanitize "$WORK/err.txt")"

step "Dumping roles, schema and data (Supabase CLI)"
dump() { # $1 = label, rest = extra flags
  local label="$1"
  shift
  retry supabase db dump --db-url "$DATABASE_URL" "$@" >/dev/null 2>"$WORK/err.txt" ||
    fail "$label dump failed: $(sanitize "$WORK/err.txt")"
}
dump Role -f "$DUMP/supabase/roles.sql" --role-only
dump Schema -f "$DUMP/supabase/schema.sql"
dump Data -f "$DUMP/supabase/data.sql" --use-copy --data-only

step "Counting rows after the dump"
retry q PROD "$COUNT_SQL" >"$WORK/counts-after.tsv" 2>"$WORK/err.txt" ||
  fail "Could not count production rows: $(sanitize "$WORK/err.txt")"

step "Full pg_dump of public, auth and storage (best effort)"
if retry pg sh -c 'pg_dump "$DATABASE_URL" --format=custom --schema=public --schema=auth --schema=storage --file=/work/'"$NAME"'/full.dump' \
  >/dev/null 2>"$WORK/err.txt"; then
  M[full_dump]="included"
  echo "    full dump: done"
else
  rm -f "$DUMP/full.dump"
  M[full_dump]="not included"
  warn "The full pg_dump did not complete ($(sanitize "$WORK/err.txt")); the Supabase CLI dump is still complete."
fi

step "Saving the app's triggers on Supabase-managed tables"
retry q PROD "$APP_TRIGGERS_SQL" >"$DUMP/supabase/app-triggers.sql" 2>"$WORK/err.txt" ||
  fail "Could not read the app's triggers: $(sanitize "$WORK/err.txt")"
echo "    $(grep -c 'CREATE OR REPLACE TRIGGER' "$DUMP/supabase/app-triggers.sql" || true) triggers saved"

# The dump must contain what matters.
for f in schema.sql data.sql; do
  [ -s "$DUMP/supabase/$f" ] || fail "$f is empty"
done
[ -f "$DUMP/supabase/roles.sql" ] || fail "roles.sql is missing"
grep -qE 'CREATE TABLE( IF NOT EXISTS)? "?public"?\."?profiles"?' "$DUMP/supabase/schema.sql" ||
  fail "schema.sql has no public.profiles table"
grep -qE '^COPY "?public"?\."?profiles"?' "$DUMP/supabase/data.sql" ||
  fail "data.sql has no public.profiles data"
if grep -qE '^COPY "?storage"?\."?objects"?' "$DUMP/supabase/data.sql"; then
  M[storage_records]="included (data.sql)"
elif [ "${M[full_dump]}" = "included" ]; then
  M[storage_records]="included (full.dump only)"
else
  M[storage_records]="not included"
  warn "The backup has no Storage object records"
fi
if grep -qE '^COPY "?supabase_migrations"?\."?schema_migrations"?' "$DUMP/supabase/data.sql"; then
  M[migration_history]="included"
else
  M[migration_history]="not included (the schema itself is; history is in supabase/migrations)"
fi

# ---- 2. encrypt -------------------------------------------------------------------------------
step "Packing and encrypting"
cp "$WORK/counts-after.tsv" "$DUMP/row-counts.tsv"
cp "$WORK/catalog-prod.txt" "$DUMP/schema-objects.txt"
cp "$WORK/grants-prod.txt" "$DUMP/grants.txt"
cp "$WORK/storage-policies-prod.txt" "$DUMP/storage-policies.txt"
{
  echo "backup: $NAME"
  echo "taken (UTC): $STAMP"
  echo "database: ${M[database_version]}"
  echo "supabase cli: ${M[supabase_cli]}"
  echo "postgres client image: $PG_IMAGE"
  echo "files:"
  (cd "$DUMP" && find . -type f ! -name MANIFEST.txt | sort | xargs sha256sum)
} >"$DUMP/MANIFEST.txt"
tar -C "$WORK" -czf "$WORK/$NAME.tar.gz" "$NAME"

# The throwaway key that lets this run test decryption; destroyed with $EPHEMERAL on exit.
GNUPGHOME="$EPHEMERAL" gpg --batch --quiet --pinentry-mode loopback --passphrase '' \
  --quick-gen-key "backup restore test <restore-test@tubify.invalid>" future-default default 1d >/dev/null 2>&1 ||
  fail "Could not make the restore-test key"
GNUPGHOME="$EPHEMERAL" gpg --batch --armor --export >"$EPHEMERAL/test-public.asc" 2>/dev/null
GNUPGHOME="$EPHEMERAL" gpg --batch --yes --quiet --trust-model always \
  --personal-cipher-preferences "AES256 AES192 AES" \
  --recipient-file "$PUBLIC_KEY" --recipient-file "$EPHEMERAL/test-public.asc" \
  --output "$ENC" --encrypt "$WORK/$NAME.tar.gz" || fail "Encryption failed"
# The archive must really be public-key encrypted, integrity protected, and readable by the owner's
# key before anything is uploaded.
if ! is_public_key_encrypted "$ENC" || ! is_encrypted_to "$ENC" "$PUBLIC_KEY"; then
  rm -f "$ENC"
  fail "Encryption check failed"
fi
M[integrity_protected]="yes"
M[recipient_fingerprint]="$(gpg --batch --show-keys --with-colons "$PUBLIC_KEY" 2>/dev/null | awk -F: '$1 == "fpr" { print $10; exit }')"
(cd "$OUT_DIR" && sha256sum "$NAME.tar.gz.gpg" >"$NAME.tar.gz.gpg.sha256")
M[encrypted_file]="$NAME.tar.gz.gpg"
M[encrypted_bytes]="$(stat -c %s "$ENC")"
M[encrypted_sha256]="$(cut -d' ' -f1 "$ENC.sha256")"
echo "    encrypted: $NAME.tar.gz.gpg ($(du -h "$ENC" | cut -f1))"

# The unencrypted dump is not needed any more: everything below works from the encrypted file.
find "$WORK/$NAME" "$WORK/$NAME.tar.gz" -type f -exec shred -u {} + ||
  fail "Could not destroy the unencrypted dump"
rm -rf "${WORK:?}/$NAME"

# ---- 3. prove the encrypted file restores ------------------------------------------------------
M[restore_result]="failed"
step "Decrypting the encrypted backup"
mkdir -p "$WORK/restore"
GNUPGHOME="$EPHEMERAL" gpg --batch --verbose --decrypt --output "$WORK/restore.tar.gz" "$ENC" \
  2>"$WORK/gpg.txt" || {
  M[decryption]="failed"
  fail "The encrypted backup could not be decrypted"
}
if grep -q "AES256" "$WORK/gpg.txt"; then M[cipher]="AES-256"; else M[cipher]="other"; fi
tar -C "$WORK/restore" -xzf "$WORK/restore.tar.gz"
shred -u "$WORK/restore.tar.gz"
R="$WORK/restore/$NAME"
(cd "$R" && sed -n '/^files:$/,$p' MANIFEST.txt | tail -n +2 | sha256sum -c --quiet - >/dev/null 2>&1) || {
  M[decryption]="failed (checksum)"
  fail "A file in the decrypted backup does not match its recorded checksum"
}
M[decryption]="passed"
echo "    decrypted, every file matches its checksum"

step "Starting a disposable local Supabase database"
(
  cd "$VERIFY_DIR"
  # No terminal here: any question init would ask reads end-of-input and takes its default.
  supabase init </dev/null >"$WORK/init.txt" 2>&1 || true
  # Supabase CLI 3.4+ writes config.jsonc; earlier versions config.toml.
  if [ -f supabase/config.jsonc ]; then
    sed -i -E 's/("major_version"[[:space:]]*:[[:space:]]*)[0-9]+/\117/' supabase/config.jsonc
  elif [ -f supabase/config.toml ]; then
    sed -i 's/^major_version = .*/major_version = 17/' supabase/config.toml
  else
    echo "::error::supabase init did not create a project. Its output:"
    local_tail "$WORK/init.txt"
    exit 1
  fi
  supabase db start >"$WORK/start.txt" 2>&1 || {
    echo "::error::Could not start the disposable database. Its output:"
    local_tail "$WORK/start.txt" 40
    exit 1
  }
) || fail "The disposable database did not start"

step "Restoring roles"
# Roles first, statement by statement: Supabase-managed roles already exist and cannot be changed
# by postgres (see roles_unexpected_errors in lib.sh). Anything else that fails stops the restore.
docker run --rm --network host -v "$R/supabase:/dump:ro" "$PG_IMAGE" \
  psql "$LOCAL_DB" -X -q -f /dump/roles.sql >/dev/null 2>"$WORK/roles-err.txt" || true
unexpected="$(roles_unexpected_errors "$WORK/roles-err.txt")"
[ -z "$unexpected" ] || fail "Roles did not restore: $(head -1 <<<"$unexpected")"
echo "    roles: done ($(roles_skipped_count "$WORK/roles-err.txt") statements on Supabase-managed roles skipped)"

step "Restoring schema and data (one transaction)"
restore_prelude_sql >"$R/supabase/restore-prelude.sql"
drop_empty_copies "$R/supabase/data.sql" "$R/supabase/data-restore.sql" 2>"$WORK/empty.txt"
echo "    $(cat "$WORK/empty.txt") empty tables skipped (no rows to restore)"
docker run --rm --network host -v "$R/supabase:/dump:ro" "$PG_IMAGE" \
  psql "$LOCAL_DB" -X -q --single-transaction -v ON_ERROR_STOP=1 \
  --file /dump/restore-prelude.sql --file /dump/schema.sql --file /dump/app-triggers.sql \
  --command 'SET session_replication_role = replica' --file /dump/data-restore.sql \
  >/dev/null 2>"$WORK/err.txt" ||
  fail "The backup did not restore: $(sanitize "$WORK/err.txt")"

step "Comparing row counts with production"
q LOCAL "$COUNT_SQL" >"$WORK/counts-restored.tsv" 2>"$WORK/err.txt" ||
  fail "Could not count restored rows: $(sanitize "$WORK/err.txt")"
# Every table production had must be restored with a row count between the counts taken before and
# after the dump (rows can be added while it runs). Only table names are ever printed.
mismatches="$(compare_counts "$WORK/counts-before.tsv" "$WORK/counts-after.tsv" "$WORK/counts-restored.tsv")"
tables="$(wc -l <"$WORK/counts-before.tsv" | tr -d ' ')"
if [ -n "$mismatches" ]; then
  M[row_counts]="failed"
  fail "The restored copy does not match production for: $(tr '\n' ' ' <<<"$mismatches")"
fi
M[row_counts]="passed ($tables tables)"
echo "    row counts: all $tables tables match production"

step "Comparing schema objects with production"
q LOCAL "$CATALOG_SQL" >"$WORK/catalog-restored.txt" 2>"$WORK/err.txt" ||
  fail "Could not read restored schema objects: $(sanitize "$WORK/err.txt")"
diff_objects="$(compare_catalogs "$WORK/catalog-prod.txt" "$WORK/catalog-restored.txt")"
objects="$(wc -l <"$WORK/catalog-prod.txt" | tr -d ' ')"
if [ -n "$diff_objects" ]; then
  M[schema_objects]="failed"
  echo "$diff_objects" | head -20 | sed 's/^/    /'
  fail "The restored schema differs from production ($(wc -l <<<"$diff_objects" | tr -d ' ') objects)"
fi
M[schema_objects]="passed ($objects functions, policies, triggers, constraints, indexes, views, RLS settings, sequences, types)"
echo "    schema objects: all $objects match production"

step "Comparing API-role privileges with production"
q LOCAL "$GRANTS_SQL" >"$WORK/grants-restored.txt" 2>"$WORK/err.txt" ||
  fail "Could not read restored grants: $(sanitize "$WORK/err.txt")"
diff_grants="$(compare_catalogs "$WORK/grants-prod.txt" "$WORK/grants-restored.txt")"
if [ -n "$diff_grants" ]; then
  M[grants]="failed"
  echo "$diff_grants" | head -20 | sed 's/^/    /'
  fail "The restored privileges differ from production ($(wc -l <<<"$diff_grants" | tr -d ' ') entries)"
fi
M[grants]="passed"
echo "    privileges: identical to production"
q LOCAL "$DEFAULT_ACL_SQL" >"$WORK/default-acl-restored.txt" 2>/dev/null || true
diff_defaults="$(compare_catalogs "$WORK/default-acl-prod.txt" "$WORK/default-acl-restored.txt" | wc -l | tr -d ' ')"
[ "$diff_defaults" = "0" ] ||
  warn "$diff_defaults default-privilege entries differ from production: objects created after a restore may need explicit grants"

step "Checking every foreign key"
printf '%s\n' "$FK_SQL" | docker run --rm -i --network host "$PG_IMAGE" \
  psql "$LOCAL_DB" -X -q -A -t -v ON_ERROR_STOP=1 >"$WORK/fk.txt" 2>"$WORK/err.txt" ||
  fail "Could not check foreign keys: $(sanitize "$WORK/err.txt")"
if [ -s "$WORK/fk.txt" ]; then
  M[foreign_keys]="failed"
  fail "Rows point at missing rows through: $(tr '\n' ' ' <"$WORK/fk.txt")"
fi
M[foreign_keys]="passed"
echo "    foreign keys: every relationship is intact"

step "Checking the restored database is usable"
# The app's signed-in role can query it, with row-level security in force (no rows are printed):
# a table it is granted SELECT on (the grants were compared with production above), RLS enabled.
usable_table="$(q LOCAL "select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
    and has_table_privilege('authenticated', c.oid, 'SELECT') order by 1 limit 1" 2>"$WORK/err.txt")" ||
  fail "Could not inspect the restored database: $(sanitize "$WORK/err.txt")"
[ -n "$usable_table" ] || fail "No RLS-protected table is readable by the authenticated role"
q LOCAL "begin; set local role authenticated; select count(*) from $usable_table; rollback;" >/dev/null 2>"$WORK/err.txt" ||
  fail "The authenticated role cannot query the restored database: $(sanitize "$WORK/err.txt")"
q LOCAL "select extname from pg_extension order by 1" >"$WORK/extensions-restored.txt" 2>/dev/null || true
missing_ext="$(LC_ALL=C comm -23 <(LC_ALL=C sort "$WORK/extensions-prod.txt") <(LC_ALL=C sort "$WORK/extensions-restored.txt") | tr '\n' ' ')"
[ -z "${missing_ext// /}" ] || warn "Extensions not present after the restore: $missing_ext"
q LOCAL "$STORAGE_POLICY_SQL" >"$WORK/storage-policies-restored.txt" 2>/dev/null || true
missing_sp="$(LC_ALL=C comm -23 <(LC_ALL=C sort "$WORK/storage-policies-prod.txt") <(LC_ALL=C sort "$WORK/storage-policies-restored.txt") | wc -l | tr -d ' ')"
[ "$missing_sp" = "0" ] || warn "$missing_sp Storage policies are not re-created by the restore (re-apply them from supabase/migrations)"
M[usability]="passed (authenticated can query with RLS on)"
echo "    usable: yes"

M[restore_result]="passed"
M[restore_detail]="Decrypted the encrypted file and restored it into a disposable local Supabase database (${M[supabase_cli]}); all checks passed."
step "Done: backup encrypted and its restore verified. Unencrypted files and the disposable database are removed on exit."
