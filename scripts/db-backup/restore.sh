#!/usr/bin/env bash
# Restores a backup made by backup.sh. Step by step in docs/DATABASE_BACKUPS.md.
#
#   Decrypt and unpack only (to look inside, or to take one table's data):
#     bash scripts/db-backup/restore.sh <backup.tar.gz.gpg> --extract-only <folder>
#
#   Restore into a database (normally a NEW, empty Supabase project):
#     TARGET_DATABASE_URL='postgresql://...' bash scripts/db-backup/restore.sh <backup.tar.gz.gpg>
#
# Needs: gpg with the backup PRIVATE key imported (gpg --import tubify-db-backup-PRIVATE-KEY.asc),
# and psql 17 (or Docker, which is used when psql is not installed).
#
# Safety: it refuses a database that already has profiles (so it is never run over a live database
# by mistake) unless --allow-nonempty is given, and it restores the schema and data in ONE
# transaction: they either complete or change nothing. Roles come first, statement by statement:
# settings of the roles Supabase itself manages are skipped (a new project already has them and
# its postgres user may not change them); any other role error stops the restore. Unencrypted
# files are deleted when it ends (unless --extract-only).
set -euo pipefail
set +x # never trace: commands here carry the connection string
umask 077
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# roles_unexpected_errors, roles_skipped_count
# shellcheck source=scripts/db-backup/lib.sh
. "$REPO_ROOT/scripts/db-backup/lib.sh"

FILE="${1:?usage: restore.sh <backup.tar.gz.gpg> [--extract-only <folder> | --allow-nonempty]}"
MODE="restore"
EXTRACT_TO=""
ALLOW_NONEMPTY=0
shift
while [ $# -gt 0 ]; do
  case "$1" in
    --extract-only) MODE="extract"; EXTRACT_TO="${2:?--extract-only needs a folder}"; shift 2 ;;
    --allow-nonempty) ALLOW_NONEMPTY=1; shift ;;
    *) echo "unknown option: $1"; exit 2 ;;
  esac
done
[ -f "$FILE" ] || { echo "No such file: $FILE"; exit 1; }

# The download's checksum, when it sits next to the file.
if [ -f "$FILE.sha256" ]; then
  (cd "$(dirname "$FILE")" && sha256sum -c "$(basename "$FILE").sha256" >/dev/null) \
    || { echo "The backup file does not match its checksum: it is damaged or incomplete."; exit 1; }
  echo "checksum: ok"
fi

WORK="$(mktemp -d)"
# Always: after a successful --extract-only the folder is already empty (its contents were moved
# to the folder asked for); after a failure it may hold decrypted files, which must not remain.
cleanup() {
  find "$WORK" -type f -exec shred -u {} + 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "decrypting…"
gpg --batch --quiet --decrypt --output "$WORK/backup.tar.gz" "$FILE" \
  || { echo "Could not decrypt. Is the backup private key imported (gpg --import <key file>)?"; exit 1; }
tar -C "$WORK" -xzf "$WORK/backup.tar.gz"
rm -f "$WORK/backup.tar.gz"
DIR="$(find "$WORK" -mindepth 1 -maxdepth 1 -type d -name 'tubify-db-*' | head -1)"
[ -n "$DIR" ] || { echo "Unexpected archive contents."; exit 1; }

# Every file must match the checksum recorded when the backup was taken.
(cd "$DIR" && sed -n '/^files:$/,$p' MANIFEST.txt | tail -n +2 | sha256sum -c --quiet -) \
  || { echo "A file in the backup does not match its recorded checksum."; exit 1; }
echo "contents: ok"
sed -n '1,/^files:$/p' "$DIR/MANIFEST.txt" | sed '$d'

if [ "$MODE" = "extract" ]; then
  mkdir -p "$EXTRACT_TO"
  mv "$DIR" "$EXTRACT_TO/"
  rm -rf "$WORK"
  echo "Unpacked to $EXTRACT_TO/$(basename "$DIR") — it is UNENCRYPTED: delete it when you are done."
  exit 0
fi

: "${TARGET_DATABASE_URL:?Set TARGET_DATABASE_URL to the database to restore into}"
export TARGET_DATABASE_URL
psql_run() {
  if command -v psql >/dev/null 2>&1; then
    psql "$TARGET_DATABASE_URL" "$@"
  else
    docker run --rm -i --network host -e TARGET_DATABASE_URL -v "$DIR/supabase:/dump:ro" postgres:17 \
      sh -c 'psql "$TARGET_DATABASE_URL" "$@"' psql "$@"
  fi
}
SQL_DIR="$DIR/supabase"
command -v psql >/dev/null 2>&1 || SQL_DIR="/dump"

existing="$(psql_run -X -q -A -t -c "select case when to_regclass('public.profiles') is null then 0 else (select count(*) from public.profiles) end" 2>/dev/null || echo "?")"
if [ "$existing" = "?" ]; then echo "Could not connect to the target database."; exit 1; fi
if [ "$existing" != "0" ] && [ "$ALLOW_NONEMPTY" != "1" ]; then
  echo "STOP: the target database already has $existing profiles. Restore into a NEW, empty project,"
  echo "or pass --allow-nonempty if you are certain (see docs/DATABASE_BACKUPS.md)."
  exit 1
fi

echo "restoring roles…"
psql_run -X -q --file "$SQL_DIR/roles.sql" >/dev/null 2>"$WORK/roles-err.txt" || true
unexpected="$(roles_unexpected_errors "$WORK/roles-err.txt")"
if [ -n "$unexpected" ]; then
  echo "Roles did not restore:"
  echo "$unexpected"
  exit 1
fi
echo "roles: done ($(roles_skipped_count "$WORK/roles-err.txt") statements on Supabase-managed roles skipped)"

echo "restoring schema and data (one transaction: all or nothing)…"
# Empty tables' COPY blocks are skipped (see drop_empty_copies in lib.sh); every row is restored.
drop_empty_copies "$DIR/supabase/data.sql" "$DIR/supabase/data-restore.sql" 2>/dev/null
# The app's triggers on Supabase's own tables (auth.users), saved separately; older backups lack it.
[ -f "$DIR/supabase/app-triggers.sql" ] || : >"$DIR/supabase/app-triggers.sql"
# Restored objects get exactly the dump's privileges, not Supabase's grant-everything defaults.
restore_prelude_sql >"$DIR/supabase/restore-prelude.sql"
psql_run -X -q --single-transaction -v ON_ERROR_STOP=1 \
  --file "$SQL_DIR/restore-prelude.sql" --file "$SQL_DIR/schema.sql" --file "$SQL_DIR/app-triggers.sql" \
  --command 'SET session_replication_role = replica' --file "$SQL_DIR/data-restore.sql" >/dev/null
echo "restored. Production's row counts, schema objects and grants at backup time are in row-counts.tsv,"
echo "schema-objects.txt and grants.txt inside the backup (--extract-only). Storage policies"
echo "(storage-policies.txt) and Storage FILES are not restored: see docs/DATABASE_BACKUPS.md."
