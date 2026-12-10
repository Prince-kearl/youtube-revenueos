#!/usr/bin/env bash
# Tests the database backup's packing, encryption and restore tooling (scripts/db-backup) without a
# database or Docker: a throwaway key pair, a fake dump, then restore.sh and the helpers in lib.sh.
# Run by tests/database-backup.test.ts. Prints PASS/FAIL lines; exits non-zero on any failure.
set -uo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
. "$REPO/scripts/db-backup/lib.sh"
T="$(mktemp -d /tmp/dbbt.XXXXXX)"
pass=0
fail=0
check() { if eval "$2"; then echo "PASS  $1"; pass=$((pass + 1)); else echo "FAIL  $1"; fail=$((fail + 1)); fi; }
finish() {
  for h in "$T/k" "$T/e"; do GNUPGHOME="$h" gpgconf --kill all >/dev/null 2>&1 || true; done
  rm -rf "$T"
}
trap finish EXIT

# A throwaway key pair (the real private key is never needed here).
mkdir -p "$T/k" "$T/e"
chmod 700 "$T/k" "$T/e"
GNUPGHOME="$T/k" gpg --batch --quiet --pinentry-mode loopback --passphrase '' \
  --quick-gen-key "backup self-test <test@example.invalid>" future-default default never >/dev/null 2>&1
GNUPGHOME="$T/k" gpg --armor --export > "$T/public.asc" 2>/dev/null
check "a throwaway key pair was made" "[ -s '$T/public.asc' ]"

# The repository's key is a public key only.
check "the repository holds the backup PUBLIC key only" \
  "grep -q 'BEGIN PGP PUBLIC KEY BLOCK' '$REPO/.github/backup/backup-public-key.asc' && ! grep -q PRIVATE '$REPO/.github/backup/backup-public-key.asc'"
check "the repository's public key can encrypt" \
  "echo x | GNUPGHOME='$T/e' gpg --batch --quiet --trust-model always --recipient-file '$REPO/.github/backup/backup-public-key.asc' --encrypt >/dev/null 2>&1"

# A fake dump, packed exactly as backup.sh packs it.
NAME="tubify-db-2026-01-01T000000Z"
W="$T/w"
D="$W/$NAME"
mkdir -p "$D/supabase" "$T/out"
printf -- '-- roles\n' > "$D/supabase/roles.sql"
printf 'CREATE TABLE IF NOT EXISTS "public"."profiles" (id uuid);\n' > "$D/supabase/schema.sql"
printf 'COPY "public"."profiles" ("id") FROM stdin;\n\\.\n' > "$D/supabase/data.sql"
printf 'public.profiles|5\n' > "$D/row-counts.tsv"
{
  echo "backup: $NAME"
  echo "taken (UTC): test"
  echo "postgres image: postgres:17"
  echo "supabase cli: test"
  echo "restore verified: yes (1 tables)"
  echo "files:"
  (cd "$D" && find . -type f ! -name MANIFEST.txt | sort | xargs sha256sum)
} > "$D/MANIFEST.txt"
tar -C "$W" -czf "$W/$NAME.tar.gz" "$NAME"
enc() { GNUPGHOME="$T/e" gpg --batch --yes --quiet --trust-model always --recipient-file "$T/public.asc" --output "$2" --encrypt "$1" 2>/dev/null; }
enc "$W/$NAME.tar.gz" "$T/out/$NAME.tar.gz.gpg"
(cd "$T/out" && sha256sum "$NAME.tar.gz.gpg" > "$NAME.tar.gz.gpg.sha256")

check "the schema check matches the Supabase CLI's CREATE TABLE" \
  "grep -qE 'CREATE TABLE( IF NOT EXISTS)? \"?public\"?\.\"?profiles\"?' '$D/supabase/schema.sql'"
check "the data check matches its COPY" "grep -qE '^COPY \"?public\"?\.\"?profiles\"?' '$D/supabase/data.sql'"
check "an encrypted backup is recognised as public-key encrypted" "GNUPGHOME='$T/e' is_public_key_encrypted '$T/out/$NAME.tar.gz.gpg'"
check "an unencrypted archive is not" "! GNUPGHOME='$T/e' is_public_key_encrypted '$W/$NAME.tar.gz'"
check "no plaintext SQL is visible in the encrypted file" "! grep -aq 'CREATE TABLE' '$T/out/$NAME.tar.gz.gpg'"

# restore.sh: decrypt, verify, unpack.
out="$(GNUPGHOME="$T/k" bash "$REPO/scripts/db-backup/restore.sh" "$T/out/$NAME.tar.gz.gpg" --extract-only "$T/x" 2>&1)"
rc=$?
check "restore.sh decrypts, verifies and unpacks" "[ $rc -eq 0 ] && cmp -s '$T/x/$NAME/supabase/data.sql' '$D/supabase/data.sql'"
check "it checks the download and every file" "echo \"\$out\" | grep -q 'checksum: ok' && echo \"\$out\" | grep -q 'contents: ok'"

out="$(GNUPGHOME="$T/e" bash "$REPO/scripts/db-backup/restore.sh" "$T/out/$NAME.tar.gz.gpg" --extract-only "$T/x2" 2>&1)"
rc=$?
check "without the private key nothing is decrypted" "[ $rc -ne 0 ] && echo \"\$out\" | grep -q 'Could not decrypt' && [ ! -e '$T/x2' ]"

cp "$T/out/$NAME.tar.gz.gpg" "$T/damaged.tar.gz.gpg"
sed "s/$NAME.tar.gz.gpg/damaged.tar.gz.gpg/" "$T/out/$NAME.tar.gz.gpg.sha256" > "$T/damaged.tar.gz.gpg.sha256"
printf 'x' >> "$T/damaged.tar.gz.gpg"
out="$(GNUPGHOME="$T/k" bash "$REPO/scripts/db-backup/restore.sh" "$T/damaged.tar.gz.gpg" --extract-only "$T/x3" 2>&1)"
rc=$?
check "a damaged download is refused" "[ $rc -ne 0 ] && echo \"\$out\" | grep -q 'does not match its checksum'"

echo "changed" >> "$D/supabase/data.sql"
tar -C "$W" -czf "$W/t.tar.gz" "$NAME"
enc "$W/t.tar.gz" "$T/tampered.tar.gz.gpg"
mkdir -p "$T/tmp4"
out="$(TMPDIR="$T/tmp4" GNUPGHOME="$T/k" bash "$REPO/scripts/db-backup/restore.sh" "$T/tampered.tar.gz.gpg" --extract-only "$T/x4" 2>&1)"
rc=$?
check "a file changed after the backup was taken is refused" "[ $rc -ne 0 ] && echo \"\$out\" | grep -q 'does not match its recorded checksum'"
check "and leaves no decrypted files behind" "[ -z \"\$(ls -A '$T/tmp4')\" ] && [ ! -e '$T/x4' ]"

out="$(GNUPGHOME="$T/k" bash "$REPO/scripts/db-backup/restore.sh" "$T/out/$NAME.tar.gz.gpg" 2>&1)"
rc=$?
check "a restore without a target database is refused" "[ $rc -ne 0 ] && echo \"\$out\" | grep -q 'TARGET_DATABASE_URL'"

# The restore test's row-count comparison.
printf 'public.a|10\npublic.b|5\nauth.users|3\n' > "$T/before"
printf 'public.a|12\npublic.b|5\nauth.users|3\n' > "$T/after"
printf 'public.a|11\npublic.b|5\nauth.users|3\n' > "$T/ok"
printf 'public.a|11\npublic.b|4\n' > "$T/bad"
check "restored counts within the before/after range pass" "[ -z \"\$(compare_counts '$T/before' '$T/after' '$T/ok')\" ]"
check "a short table and a missing table are reported, by name only" \
  "[ \"\$(compare_counts '$T/before' '$T/after' '$T/bad' | sort | tr '\n' ' ')\" = 'auth.users public.b ' ]"

# Errors reach the public log without values.
printf 'psql:/dump/data.sql:42: ERROR:  duplicate key value violates unique constraint "profiles_email_key"\nDETAIL:  Key (email)=(jane@example.com) already exists.\n' > "$T/err"
s="$(sanitize "$T/err")"
check "a database error is logged without its values" \
  "echo \"\$s\" | grep -q 'duplicate key' && ! echo \"\$s\" | grep -qE 'jane|example\.com|profiles_email_key'"

# Connection details never reach the public log through an error message.
printf 'pg_dump: error: connection to server at "aws-0-eu-west-2.pooler.supabase.com" (13.40.1.2), port 5432 failed: FATAL:  password authentication failed for user "postgres.abcdefghijklmnop"\n' > "$T/err2"
printf 'error: could not connect to postgresql://postgres.abcdefghijklmnop:S3cretPass@db.abcdefghijklmnop.supabase.co:5432/postgres password=S3cretPass\n' > "$T/err3"
s="$(sanitize "$T/err2") $(sanitize "$T/err3")"
check "connection errors are logged without host, IP, user, URL or password" \
  "echo \"\$s\" | grep -q 'authentication failed' && ! echo \"\$s\" | grep -qE 'pooler\.supabase|13\.40|abcdefghijklmnop|S3cretPass|postgresql://'"
printf 'Started supabase local development setup.\nanon key: eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.abc123\nDB URL: postgresql://postgres:postgres@127.0.0.1:54322/postgres\nservice_role key = sb_secret_123\n' > "$T/start"
s="$(local_tail "$T/start")"
check "local tool output is shown without keys, JWTs or URLs" \
  "echo \"\$s\" | grep -q 'Started supabase' && ! echo \"\$s\" | grep -qE 'eyJ|postgresql://|sb_secret_123'"

# The backup is encrypted to the owner's key AND a throwaway key; the throwaway key decrypts it.
mkdir -p "$T/eph" && chmod 700 "$T/eph"
GNUPGHOME="$T/eph" gpg --batch --quiet --pinentry-mode loopback --passphrase '' \
  --quick-gen-key "restore test <t@example.invalid>" future-default default 1d >/dev/null 2>&1
GNUPGHOME="$T/eph" gpg --batch --armor --export > "$T/eph.asc" 2>/dev/null
REPO_KEY="$REPO/.github/backup/backup-public-key.asc"
GNUPGHOME="$T/eph" gpg --batch --yes --quiet --trust-model always --personal-cipher-preferences "AES256 AES192 AES" \
  --recipient-file "$REPO_KEY" --recipient-file "$T/eph.asc" --output "$T/two.gpg" --encrypt "$W/$NAME.tar.gz" 2>/dev/null
check "a backup encrypted to two keys is public-key encrypted and integrity protected" "GNUPGHOME='$T/eph' is_public_key_encrypted '$T/two.gpg'"
check "it is encrypted to the owner's backup key" "GNUPGHOME='$T/eph' is_encrypted_to '$T/two.gpg' '$REPO_KEY'"
check "a file encrypted only to another key is not" "! GNUPGHOME='$T/e' is_encrypted_to '$T/out/$NAME.tar.gz.gpg' '$REPO_KEY'"
GNUPGHOME="$T/eph" gpg --batch --verbose --decrypt --output "$T/two.tar.gz" "$T/two.gpg" 2>"$T/two.log"
check "the throwaway key decrypts it to the exact original" "cmp -s '$T/two.tar.gz' '$W/$NAME.tar.gz'"
check "with AES-256" "grep -q AES256 '$T/two.log'"
GNUPGHOME="$T/eph" gpgconf --kill all >/dev/null 2>&1 || true
cp "$T/two.gpg" "$T/two-tampered.gpg"
printf '\x00\x00\x00' | dd of="$T/two-tampered.gpg" bs=1 seek=400 conv=notrunc 2>/dev/null
mkdir -p "$T/eph2" && cp -r "$T/eph/." "$T/eph2/" 2>/dev/null
GNUPGHOME="$T/eph2" gpg --batch --quiet --decrypt --output "$T/tampered.out" "$T/two-tampered.gpg" >/dev/null 2>&1
rc=$?
check "a tampered encrypted file fails to decrypt" "[ $rc -ne 0 ]"
GNUPGHOME="$T/eph2" gpgconf --kill all >/dev/null 2>&1 || true

# Roles: Supabase-managed roles are skipped, anything else fails the restore.
printf 'psql:/dump/roles.sql:13: ERROR:  "authenticator" is a reserved role, only superusers can modify it\npsql:/dump/roles.sql:14: ERROR:  role "anon" already exists\n' > "$T/roles-ok"
printf 'psql:/dump/roles.sql:13: ERROR:  "authenticator" is a reserved role, only superusers can modify it\npsql:/dump/roles.sql:20: ERROR:  syntax error at or near "CREAT"\n' > "$T/roles-bad"
check "reserved-role statements are skipped" "[ -z \"\$(roles_unexpected_errors '$T/roles-ok')\" ] && [ \"\$(roles_skipped_count '$T/roles-ok')\" = 2 ]"
check "any other role error is reported" "roles_unexpected_errors '$T/roles-bad' | grep -q 'syntax error'"
: > "$T/roles-none"
check "no role errors, nothing reported" "[ -z \"\$(roles_unexpected_errors '$T/roles-none')\" ] && [ \"\$(roles_skipped_count '$T/roles-none')\" = 0 ]"

# Empty COPY blocks are dropped; blocks with rows are kept exactly.
printf 'SET x = 1;\nCOPY "storage"."buckets_vectors" ("id") FROM stdin;\n\\.\nCOPY "public"."profiles" ("id", "email") FROM stdin;\n1\ta@b\n2\tc@d\n\\.\nCOPY "public"."empty" ("id") FROM stdin;\n\\.\n' > "$T/data.sql"
skipped="$(drop_empty_copies "$T/data.sql" "$T/data-restore.sql" 2>&1 >/dev/null)"
check "empty COPY blocks are skipped and counted" "[ '$skipped' = 2 ] && ! grep -q 'buckets_vectors\|empty' '$T/data-restore.sql'"
check "every row of a non-empty table is kept" \
  "[ \"\$(printf 'SET x = 1;\nCOPY \"public\".\"profiles\" (\"id\", \"email\") FROM stdin;\n1\ta@b\n2\tc@d\n\\\\.\n')\" = \"\$(cat '$T/data-restore.sql')\" ]"

# The restore prelude switches off every grant-everything default for the API roles.
p="$(restore_prelude_sql)"
check "the restore prelude revokes default grants on tables, sequences and functions, in public and globally" \
  "[ \"\$(echo \"\$p\" | grep -c '^ALTER DEFAULT PRIVILEGES FOR ROLE postgres .*REVOKE ALL ON \(TABLES\|SEQUENCES\|FUNCTIONS\) FROM anon, authenticated, service_role;\$')\" = 6 ]"

# Schema objects and grants compared by name.
printf 'function public.a()\npolicy public.t.p\n' > "$T/cat-prod"
printf 'policy public.t.p\nfunction public.a()\n' > "$T/cat-same"
printf 'function public.a()\ntable public.t authenticated SELECT\n' > "$T/cat-diff"
check "identical schema objects pass" "[ -z \"\$(compare_catalogs '$T/cat-prod' '$T/cat-same')\" ]"
check "a missing and an extra object are both reported" \
  "[ \"\$(compare_catalogs '$T/cat-prod' '$T/cat-diff' | tr '\n' '|')\" = 'missing: policy public.t.p|extra: table public.t authenticated SELECT|' ]"

# manifest.json: valid JSON, only the allowed fields.
write_manifest "$T/manifest.json" backup_id=tubify-db-x taken_utc=2026-01-01T000000Z commit_sha=abc encrypted_bytes=123 \
  encrypted_sha256=deadbeef restore_result=passed row_counts='passed (3 tables)' restore_detail='say "hi"' cipher=AES-256
check "the manifest is valid JSON" "node -e 'const m=JSON.parse(require(\"fs\").readFileSync(process.argv[1],\"utf8\")); if (m.encrypted_bytes!==123||m.verification.restore_result!==\"passed\"||m.verification.detail!==\"say \\\"hi\\\"\") process.exit(1)' '$T/manifest.json'"
check "it lists what the backup does not cover" "grep -q 'Storage bucket FILES' '$T/manifest.json' && grep -q 'Vault' '$T/manifest.json'"
check "it refuses fields it does not know (no counts or data can be added)" \
  "! write_manifest '$T/m2.json' row_count_profiles=5 2>/dev/null"

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
