# Helpers for backup.sh and restore.sh, kept apart so they can be tested on their own
# (tests/db-backup/self-test.sh, run by tests/database-backup.test.ts). Sourced, not run.
#
# THE REPOSITORY IS PUBLIC, and so are its workflow logs. Nothing here may print a connection
# string, a host or user name, a password, a key, any table data or any row count.

# A failed command's error, reduced to its type. Removed: anything in parentheses or quotes (keys,
# values, constraint names), connection strings, host names, IP addresses, e-mail addresses and
# Supabase pooler user names (postgres.<project ref>). At most one line of 200 characters.
sanitize() {
  sed -E \
    -e 's#[a-zA-Z][a-zA-Z0-9+.-]*://[^[:space:]]+#<url>#g' \
    -e 's/\([^)]*\)/(…)/g' -e 's/"[^"]*"/"…"/g' -e "s/'[^']*'/'…'/g" \
    -e 's/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/<email>/g' \
    -e 's/postgres\.[a-z0-9]+/<user>/g' \
    -e 's/[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.(supabase\.(co|com|net)|amazonaws\.com|pooler\.[a-z]+)/<host>/g' \
    -e 's/[0-9]{1,3}(\.[0-9]{1,3}){3}(:[0-9]+)?/<ip>/g' \
    -e 's/(password|passwd|secret|token|key)[[:space:]]*[=:][[:space:]]*[^[:space:]]+/\1=<redacted>/Ig' \
    "$1" | grep -m1 -iE "error|fatal|fail|denied|refused|timeout|could not|cannot|unable" | cut -c1-200 || true
}

# The last lines of a LOCAL tool's output (the disposable verification database, never production),
# for diagnosing a failure. Still passed through the redactions above, line by line.
local_tail() {
  tail -n "${2:-25}" "$1" | while IFS= read -r line; do
    printf '%s\n' "$line" | sed -E \
      -e 's#[a-zA-Z][a-zA-Z0-9+.-]*://[^[:space:]]+#<url>#g' \
      -e 's/(password|passwd|secret|token|key|jwt)[[:space:]]*[=:][[:space:]]*[^[:space:]]+/\1=<redacted>/Ig' \
      -e 's/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/<jwt>/g' | cut -c1-200
  done
}

# Whether $1 is encrypted to a public key (an OpenPGP "pubkey enc packet") AND integrity protected
# (an MDC or AEAD packet, so tampering is detected on decryption). Without the private key gpg lists
# the packets but exits non-zero, so its output is read first and its status ignored.
is_public_key_encrypted() {
  local packets
  packets="$(gpg --batch --list-packets "$1" 2>/dev/null || true)"
  grep -q "pubkey enc packet" <<<"$packets" || return 1
  grep -qE "mdc_method: 2|aead encrypted packet|encrypted data packet:.*aead" <<<"$packets" || return 1
}

# Whether $1 is encrypted to the encryption subkey of the public key file $2 (by key id).
is_encrypted_to() {
  local packets keyids id
  packets="$(gpg --batch --list-packets "$1" 2>/dev/null || true)"
  keyids="$(gpg --batch --show-keys --with-colons "$2" 2>/dev/null | awk -F: '$1 == "sub" && $12 ~ /e/ { print $5 }')"
  [ -n "$keyids" ] || return 1
  for id in $keyids; do
    grep -qi "keyid $id" <<<"$packets" && return 0
  done
  return 1
}

# Tables whose restored row count is wrong. Each file has "schema.table|rows" lines: $1 production
# before the dump, $2 production after it, $3 the restored copy. A table passes when its restored
# count lies between the before and after counts (rows can be added while the dump runs). Prints
# table names only, one per line — never a count.
compare_counts() {
  awk -F'|' '
    FILENAME == ARGV[1] { before[$1] = $2; next }
    FILENAME == ARGV[2] { after[$1] = $2; next }
    { restored[$1] = $2 }
    END {
      for (t in before) {
        lo = before[t] + 0; hi = (t in after) ? after[t] + 0 : lo
        if (lo > hi) { x = lo; lo = hi; hi = x }
        if (!(t in restored) || restored[t] + 0 < lo || restored[t] + 0 > hi) print t
      }
    }' "$1" "$2" "$3"
}

# Schema objects (one "kind name" line each) that production has and the restored copy lacks, or
# that the restored copy has and production lacks: "missing: …" / "extra: …" lines. Object names
# only (the schema is public in supabase/migrations); never data.
compare_catalogs() {
  local a b
  a="$(mktemp)"
  b="$(mktemp)"
  LC_ALL=C sort -u "$1" >"$a"
  LC_ALL=C sort -u "$2" >"$b"
  LC_ALL=C comm -23 "$a" "$b" | sed 's/^/missing: /'
  LC_ALL=C comm -13 "$a" "$b" | sed 's/^/extra: /'
  rm -f "$a" "$b"
}

# Errors from restoring roles.sql that are NOT expected. A Supabase project's role dump also
# carries settings and memberships of the roles Supabase itself manages (anon, authenticated,
# authenticator, service_role, …). A new project already has those roles, configured by Supabase,
# and does not let its postgres user change them ("… is a reserved role, only superusers can modify
# it"), so those statements are skipped. Any other error — a custom role that cannot be created,
# for one — is printed (sanitized) and fails the restore.
roles_unexpected_errors() {
  grep -E "ERROR:" "$1" |
    grep -vE "is a reserved role, only superusers can modify it|role \"[^\"]+\" already exists|permission denied to (alter|grant|set) role|must have admin option on role|only roles with the .* attribute may" |
    sed -E 's/"[^"]*"/"…"/g' | cut -c1-200 || true
}
roles_skipped_count() {
  grep -cE "ERROR:" "$1" || true
}

# data.sql without its EMPTY "COPY … FROM stdin;" blocks (a COPY line followed directly by "\.").
# pg_dump writes one for every table, empty or not, and a new Supabase project does not let its
# postgres user write to some of Supabase's own internal tables (storage.buckets_vectors, for
# one), so an empty block for one of those fails the whole restore. Skipping a block with no rows
# loses nothing; a block WITH rows is always kept, so real data can never be dropped silently.
drop_empty_copies() {
  awk '
    pending != "" { if ($0 == "\\.") { pending = ""; skipped++; next } print pending; pending = "" }
    /^COPY .* FROM stdin;$/ { pending = $0; next }
    { print }
    END { if (pending != "") print pending; print skipped + 0 > "/dev/stderr" }' "$1" >"$2"
}

# SQL run first in the restore transaction. A Supabase database grants every new table, sequence
# and function in public to anon, authenticated and service_role by default; pg_dump assumes plain
# Postgres defaults, so its REVOKEs would not undo those grants and a restore would WIDEN access
# (anon could execute the admin functions). Switching those default grants off makes every
# restored object get exactly the privileges the dump records — production's.
restore_prelude_sql() {
  local scope kind
  echo "-- Restore prelude (scripts/db-backup/lib.sh): restored objects get only the dump's privileges."
  for scope in "IN SCHEMA public " ""; do
    for kind in TABLES SEQUENCES FUNCTIONS; do
      echo "ALTER DEFAULT PRIVILEGES FOR ROLE postgres ${scope}REVOKE ALL ON $kind FROM anon, authenticated, service_role;"
    done
  done
}

# A JSON string literal (for the manifest's few, controlled values).
json_str() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="$(printf '%s' "$s" | tr -d '\000-\037')"
  printf '"%s"' "$s"
}

# The non-sensitive manifest uploaded next to the encrypted backup (manifest.json). It describes the
# backup and its verification and nothing else: no row counts, no table data, no credentials, no
# host names. Arguments are name=value pairs; only the keys below are accepted.
write_manifest() {
  local out="$1"
  shift
  local -A v=()
  local kv key
  for kv in "$@"; do
    key="${kv%%=*}"
    case "$key" in
      backup_id | taken_utc | commit_sha | run_id | database_version | supabase_cli | postgres_client_image | \
        recipient_fingerprint | encrypted_file | encrypted_bytes | encrypted_sha256 | integrity_protected | \
        decryption | restore_result | restore_detail | row_counts | schema_objects | foreign_keys | grants | \
        usability | warnings | cipher | full_dump | storage_records | migration_history) v[$key]="${kv#*=}" ;;
      *) echo "write_manifest: unknown key $key" >&2; return 1 ;;
    esac
  done
  {
    printf '{\n'
    printf '  "format": 1,\n'
    for key in backup_id taken_utc commit_sha run_id database_version supabase_cli postgres_client_image \
      recipient_fingerprint encrypted_file; do
      printf '  "%s": %s,\n' "$key" "$(json_str "${v[$key]:-}")"
    done
    printf '  "encrypted_bytes": %s,\n' "${v[encrypted_bytes]:-0}"
    printf '  "encrypted_sha256": %s,\n' "$(json_str "${v[encrypted_sha256]:-}")"
    printf '  "encryption": "OpenPGP, public key (Curve25519), integrity protected",\n'
    printf '  "cipher": %s,\n' "$(json_str "${v[cipher]:-unknown}")"
    printf '  "integrity_protected": %s,\n' "$(json_str "${v[integrity_protected]:-unknown}")"
    printf '  "verification": {\n'
    for key in decryption restore_result row_counts schema_objects foreign_keys grants usability; do
      printf '    "%s": %s,\n' "$key" "$(json_str "${v[$key]:-not run}")"
    done
    for key in full_dump storage_records migration_history; do
      printf '    "%s": %s,\n' "$key" "$(json_str "${v[$key]:-unknown}")"
    done
    printf '    "detail": %s,\n' "$(json_str "${v[restore_detail]:-}")"
    printf '    "warnings": %s\n' "$(json_str "${v[warnings]:-}")"
    printf '  },\n'
    printf '  "covers": ["public schema: tables, data, functions, triggers, indexes, constraints, RLS policies, views, grants", "auth schema data (user accounts and identities)", "storage schema rows (bucket and object records, not the files; see verification.storage_records)", "custom roles and role settings", "extensions enabled in production (re-created by name)"],\n'
    printf '  "does_not_cover": ["Storage bucket FILES (only their database records)", "Vault secrets contents", "Supabase project settings: Auth providers, e-mail templates, API keys, network and SSL settings", "Edge Function code and secrets", "Vercel environment variables", "migration history (supabase_migrations) unless verification.migration_history says it is included", "role passwords"]\n'
    printf '}\n'
  } >"$out"
}
