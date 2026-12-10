# Database backups

Every night at 02:30 UTC (GitHub may start scheduled runs hours late) a GitHub Actions job
(`.github/workflows/database-backup.yml`) backs up the production database, encrypts it, **proves
the encrypted file restores**, and keeps it for 90 days. It can also be run at any time.

## What each backup contains

The artifact `tubify-db-<UTC time>` holds `tubify-db-<UTC time>.tar.gz.gpg` (the encrypted
backup), its `.sha256`, and `manifest.json` (non-sensitive: when, which commit and tool versions,
the encrypted file's size and SHA-256, and every verification result — no counts, no data, no
credentials). Inside the encrypted file:

| File                                           | What it is                                                                                                                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `supabase/roles.sql`, `schema.sql`, `data.sql` | The Supabase CLI dump: the set Supabase documents for restoring into a new project. Includes every table's data, user accounts (`auth.users`) included.          |
| `full.dump`                                    | A complete `pg_dump` of the `public`, `auth` and `storage` schemas (best effort: if it cannot be taken, the run warns and the CLI dump above is still complete). |
| `row-counts.tsv`                               | Every table's row count when the backup was taken.                                                                                                               |
| `schema-objects.txt`, `grants.txt`             | Production's functions, policies, triggers, constraints, indexes, views, RLS settings, and the API roles' privileges, by name.                                   |
| `storage-policies.txt`                         | Production's Storage policies, by name (they are not restored: see below).                                                                                       |
| `MANIFEST.txt`                                 | When it was taken, tool versions, and a SHA-256 checksum of every file.                                                                                          |

### Covered

- `public` schema: tables and all their data, functions, triggers, indexes, constraints, RLS
  policies, views, sequences, types and grants (column privileges included).
- Auth data: user accounts and identities (`auth.users`, `auth.identities` and the rest of the
  `auth` schema's data), and triggers on `auth.users` that call the app's functions.
- Storage records (`storage.buckets`, `storage.objects` rows): `manifest.json` →
  `verification.storage_records` says whether a given night included them.
- Custom roles and role settings, and the extensions production uses (re-created by name).

### NOT covered — keep these elsewhere

- **Files in Supabase Storage** (the private `workspace-files` bucket: knowledge files, logos,
  pre-publish videos of up to 2 GB). Only their database records are backed up.
- **Storage policies** are recorded (`storage-policies.txt`) but not restored: re-apply them from
  `supabase/migrations`.
- **Vault secrets**, **role passwords**, Supabase project settings (Auth providers, e-mail
  templates, API keys, network and SSL), Edge Function code and secrets, Vercel environment
  variables.
- **Migration history** (`supabase_migrations`) unless `manifest.json` says it is included; the
  migrations themselves are in `supabase/migrations`.

A database backup on its own is therefore **not** complete disaster recovery.

## How a backup is made safe

- **Encrypted before it leaves the script.** This repository is public, so its workflow artifacts
  and logs can be seen by any signed-in GitHub user. Each backup is encrypted (OpenPGP, Curve25519,
  AES-256, integrity protected) to the backup **public** key (`.github/backup/backup-public-key.asc`).
  Only the matching **private** key, which is never in GitHub, can decrypt it. Key fingerprint:
  `0A81 CD32 ACCF 484D 7B15 56B3 3A28 AAB2 B431 4CAE`. The script checks that the file really is
  encrypted to that key, and integrity protected, before anything is uploaded.
- **Restore-tested from the encrypted file, every night.** The file is also encrypted to a
  throwaway key made inside the run and destroyed when it ends. The run decrypts the encrypted file
  with it, checks every file's checksum, restores it into a **disposable local Supabase database on
  the runner** (never production, never staging), and checks every table's row count against
  production, every schema object (functions, policies, triggers, constraints, indexes, views, RLS
  settings, sequences, types), the API roles' privileges, every foreign key, and that the `anon` and
  `authenticated` roles can query it. Production is only read.
- **Nothing readable in the logs.** The job prints no data, no row counts and never the connection
  string (its user, password and host are masked too). Database errors are reported by type only.
- **Unencrypted files are destroyed** (`shred`), and the disposable database's volumes deleted, when
  the job ends, whatever happened.
- **A failed restore check still keeps the encrypted backup**, as `tubify-db-…-UNVERIFIED`, and the
  run fails: an unverified encrypted backup is better than none, but it is not a verified one.
- **Least privilege.** The job that holds the database secret can only read the repository. Issue
  notifications come from a separate job that cannot see the secret.
- **Pinned tools.** The Supabase CLI is pinned to an exact version and every action to a commit
  SHA, so an upstream release cannot change the backup unnoticed. (A floating `latest` CLI is what
  broke every backup from November to December 2026.)

## One-time setup (owner)

1. **Store the private key safely.** It was saved to `C:\Users\keten\tubify-db-backup-PRIVATE-KEY.asc`.
   Put it in your password manager (as an attachment or secure note) **and** keep a second copy
   offline (e.g. a USB drive). Then delete the file from the computer. **Without this key no backup
   can ever be read; anyone with it can read every backup.**
2. **Add the database connection string to GitHub.** Repository → Settings → Secrets and variables
   → Actions → New repository secret:
   - Name: `PRODUCTION_DATABASE_URL`
   - Value: the production **Session pooler** connection string from Supabase (Project Settings →
     Database → Connect → Session pooler, port 5432), with the database password filled in.
3. **Run the first backup now:** Actions → Database backup → Run workflow. It takes several
   minutes. A green run means the backup was taken, encrypted, and its restore verified.

## Monitoring

- **A failed run opens an issue** titled "Database backup needs attention" (or comments on the open
  one), which notifies the repository's watchers. The next verified backup closes it.
- **The watchdog** (`database-backup-watchdog.yml`, daily at 20:00 UTC) opens the same issue when
  there has been no verified backup for 36 hours, none ever, or the backup workflow is disabled.
  Its run summary shows the **last verified backup** and its age.
- GitHub pauses scheduled workflows in a public repository after **60 days without commits** (the
  watchdog too). If that happens, re-enable both under Actions.
- The list of backups is under Actions → Database backup → any run → Artifacts.

## Changing the backup tooling

The **restore drill** (`database-backup-drill.yml`) runs the real backup script against a
disposable database built from `supabase/migrations` and fake users — no production access, no
secrets — whenever the backup scripts, these workflows or the migrations change. To upgrade the
Supabase CLI or an action, change the version (the CLI in **both** workflows), push to a branch,
and merge only when the drill passes.

## Restoring

Restore into a **new, empty Supabase project**, not over production. Check the copy, then switch
the app to it (Vercel environment variables), or copy back only the data you need.

You need: the private key, `gpg`, and `psql` 17 (or Docker). On Windows, use WSL or Git Bash with
the PostgreSQL 17 client installed.

1. Download the backup: Actions → Database backup → the run → Artifacts → `tubify-db-…`. Unzip it:
   it holds `tubify-db-<date>.tar.gz.gpg`, its `.sha256` and `manifest.json`. Prefer a backup whose
   name does not end in `-UNVERIFIED`.
2. Import the private key once: `gpg --import tubify-db-backup-PRIVATE-KEY.asc`
3. To look inside, or take one table's data, without restoring:

   ```bash
   bash scripts/db-backup/restore.sh tubify-db-<date>.tar.gz.gpg --extract-only ./restore-work
   ```

   This writes **unencrypted** files: delete the folder when you are done.

4. To restore everything into the new project:

   ```bash
   TARGET_DATABASE_URL='postgresql://…new project…' \
     bash scripts/db-backup/restore.sh tubify-db-<date>.tar.gz.gpg
   ```

   It checks the download and every file against their checksums, refuses a database that already
   has users (pass `--allow-nonempty` only if you are certain), restores roles (skipping the
   settings of the roles Supabase manages, which a new project already has), then the schema and
   data in one transaction: they either complete or change nothing.

5. Compare the restored row counts with `row-counts.tsv` from step 3.
6. Re-apply the Storage policies (from `supabase/migrations`), and restore Storage files and project
   settings from wherever they are kept (they are not in this backup).

## Supabase's own backups

Supabase also backs up projects on paid plans (daily, and point-in-time recovery as an add-on),
restorable from the Supabase dashboard. Check which this project has under Project Settings →
Database → Backups: this document does not assume either. The backups here are independent of
Supabase: kept in a different place, under your own key, and tested every night. GitHub artifacts
expire after 90 days and live in the same GitHub account as the code, so for long-term or off-site
copies, download them periodically to storage you control.
