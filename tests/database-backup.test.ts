import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The nightly production database backup (.github/workflows/database-backup.yml,
// scripts/db-backup). The repository is PUBLIC — its workflow logs and artifacts are visible to any
// signed-in GitHub user — so these check that the backup is encrypted before it leaves the job,
// that nothing prints the connection string or data, and that the secret reaches only the backup
// step. tests/db-backup/self-test.sh exercises the packing, encryption and restore tooling.

const workflow = readFileSync(".github/workflows/database-backup.yml", "utf8").replace(
  /\r\n/g,
  "\n",
);
const backup = readFileSync("scripts/db-backup/backup.sh", "utf8").replace(/\r\n/g, "\n");
const restore = readFileSync("scripts/db-backup/restore.sh", "utf8").replace(/\r\n/g, "\n");

const drill = readFileSync(".github/workflows/database-backup-drill.yml", "utf8").replace(
  /\r\n/g,
  "\n",
);
const watchdog = readFileSync(".github/workflows/database-backup-watchdog.yml", "utf8").replace(
  /\r\n/g,
  "\n",
);
const job = (yml: string, name: string) => {
  const at = yml.indexOf(`\n  ${name}:\n`);
  assert.ok(at > 0, `job ${name}`);
  const next = yml.slice(at + 1).search(/\n {2}[a-z][a-z-]*:\n/);
  return next < 0 ? yml.slice(at) : yml.slice(at, at + 1 + next);
};

test("the backup runs nightly and on demand only — never for pull requests or pushes", () => {
  const on = workflow.slice(workflow.indexOf("\non:"), workflow.indexOf("\npermissions:"));
  assert.match(on, /schedule:\n\s+- cron: "30 2 \* \* \*"/);
  assert.match(on, /workflow_dispatch:/);
  assert.doesNotMatch(on, /pull_request|push:|workflow_run|issue/);
  assert.match(workflow, /\npermissions:\n {2}contents: read\n/);
  assert.match(workflow, /if: github\.repository == 'Prince-kearl\/youtube-revenueos'/);
});

test("least privilege: the job holding the database secret can only read; only the reporter writes issues", () => {
  const backupJob = job(workflow, "backup");
  const reportJob = job(workflow, "report");
  assert.match(backupJob, /permissions:\n\s+contents: read\n/);
  assert.doesNotMatch(backupJob, /: write/);
  assert.match(reportJob, /permissions:\n\s+issues: write\n/);
  assert.doesNotMatch(reportJob, /secrets\./);
  assert.match(backupJob, /persist-credentials: false/);
});

test("the database secret reaches only the backup step, as an environment variable", () => {
  const uses = workflow.match(/secrets\.[A-Z_]+/g) ?? [];
  assert.deepEqual(uses, ["secrets.PRODUCTION_DATABASE_URL"]);
  assert.match(
    workflow,
    /env:\n\s+DATABASE_URL: \$\{\{ secrets\.PRODUCTION_DATABASE_URL \}\}\n\s+run: bash scripts\/db-backup\/backup\.sh/,
  );
  // the drill and the watchdog never see a secret
  assert.doesNotMatch(drill, /secrets\.[A-Z]/);
  assert.doesNotMatch(watchdog, /secrets\.[A-Z]/);
});

test("every tool is pinned: actions by commit SHA, the Supabase CLI by exact version", () => {
  for (const yml of [workflow, drill, watchdog])
    for (const m of yml.matchAll(/uses: ([^\s]+)/g))
      assert.match(m[1], /@[0-9a-f]{40}$/, `${m[1]} must be pinned to a commit SHA`);
  for (const yml of [workflow, drill]) {
    const version = yml.match(
      /supabase\/setup-cli@[0-9a-f]{40} # v[\d.]+\n\s+with:\n\s+version: (\S+)/,
    );
    assert.ok(version, "setup-cli has a version");
    assert.match(version[1], /^\d+\.\d+\.\d+$/, "an exact CLI version, not latest or a range");
  }
  // the nightly backup and its drill use the same CLI
  const v = (yml: string) => yml.match(/setup-cli@\S+ # \S+\n\s+with:\n\s+version: (\S+)/)?.[1];
  assert.equal(v(workflow), v(drill));
  assert.match(workflow, /runs-on: ubuntu-24\.04/);
});

test("only the encrypted archive, its checksum and the manifest are uploaded, kept 90 days", () => {
  const upload = workflow.slice(workflow.indexOf("actions/upload-artifact"));
  const paths = upload.slice(upload.indexOf("path: |"), upload.indexOf("retention-days")).trim();
  for (const line of paths.split("\n").slice(1))
    assert.match(line.trim(), /(\.tar\.gz\.gpg(\.sha256)?|\/manifest\.json)$/, line);
  assert.match(upload, /retention-days: 90/);
  assert.match(upload, /if-no-files-found: error/);
  // uploaded only once the script reports an encrypted file; marked when its restore failed
  assert.match(
    workflow,
    /if: always\(\) && steps\.backup\.outputs\.encrypted == 'true'\n\s+uses: actions\/upload-artifact/,
  );
  assert.match(workflow, /-UNVERIFIED/);
  // the drill uploads its manifest only
  const drillUpload = drill.slice(drill.indexOf("actions/upload-artifact"));
  assert.match(drillUpload, /path: \$\{\{ runner\.temp \}\}\/drill-out\/manifest\.json\n/);
});

test("a failed or missing backup opens an issue; a verified one closes it", () => {
  const reportJob = job(workflow, "report");
  assert.match(reportJob, /needs: backup\n\s+if: always\(\)/);
  assert.match(reportJob, /Database backup needs attention/);
  assert.match(reportJob, /gh issue create/);
  assert.match(reportJob, /gh issue close/);
  assert.match(reportJob, /"\$RESULT" = "success" \] && \[ "\$VERIFIED" = "true" \]/);
  assert.match(watchdog, /cron: "0 20 \* \* \*"/);
  assert.match(watchdog, /permissions:\n\s+actions: read\n\s+issues: write\n/);
  assert.match(watchdog, /--status success/);
  assert.match(watchdog, /MAX_AGE_HOURS: "36"/);
  assert.match(watchdog, /\.state/);
  assert.match(watchdog, /Database backup needs attention/);
  assert.match(watchdog, /GITHUB_STEP_SUMMARY/);
});

test("backup.sh: strict, no tracing, private files, secrets masked, plaintext destroyed", () => {
  assert.match(backup, /^set -euo pipefail$/m);
  assert.match(backup, /^set \+x/m);
  assert.match(backup, /^umask 077$/m);
  assert.doesNotMatch(backup, /set -x|set -o xtrace/);
  // the connection string is never printed or put on a command line it is not needed on
  assert.doesNotMatch(backup, /echo[^\n]*\$\{?DATABASE_URL/);
  assert.match(backup, /-e DATABASE_URL/);
  assert.match(backup, /::add-mask::/);
  assert.match(backup, /--recipient-file "\$PUBLIC_KEY"/);
  assert.match(backup, /PUBLIC_KEY="\$REPO_ROOT\/\.github\/backup\/backup-public-key\.asc"/);
  assert.match(backup, /is_public_key_encrypted "\$ENC"/);
  assert.match(backup, /is_encrypted_to "\$ENC" "\$PUBLIC_KEY"/);
  // the only files written to the output folder: the encrypted archive, its checksum, the manifest
  for (const m of backup.matchAll(/\$OUT_DIR\/[^"\s)]+/g))
    assert.match(m[0], /\.tar\.gz\.gpg|manifest\.json/, m[0]);
  assert.match(backup, /trap cleanup EXIT/);
  assert.match(backup, /shred -u/);
  // the disposable database's volumes, which hold the restored copy, are deleted
  assert.match(backup, /supabase stop --no-backup/);
  // the throwaway key is destroyed
  assert.match(backup, /find "\$EPHEMERAL" -type f -exec shred -u/);
});

test("backup.sh encrypts first, then proves the ENCRYPTED file restores", () => {
  const at = (s: string) => {
    const i = backup.indexOf(s);
    assert.ok(i > 0, s);
    return i;
  };
  const encrypt = at('--output "$ENC" --encrypt');
  const shredDump = at('find "$WORK/$NAME" "$WORK/$NAME.tar.gz" -type f -exec shred -u');
  const decrypt = at('--decrypt --output "$WORK/restore.tar.gz" "$ENC"');
  const restore = at("Restoring schema and data");
  assert.ok(encrypt < shredDump && shredDump < decrypt && decrypt < restore);
  for (const check of [
    'compare_counts "$WORK/counts-before.tsv"',
    'compare_catalogs "$WORK/catalog-prod.txt"',
    'compare_catalogs "$WORK/grants-prod.txt"',
    "Checking every foreign key",
    "set local role authenticated",
  ])
    assert.ok(at(check) > restore, check);
  assert.match(backup, /--single-transaction -v ON_ERROR_STOP=1/);
  assert.match(backup, /SET session_replication_role = replica/);
  assert.match(backup, /roles_unexpected_errors "\$WORK\/roles-err\.txt"/);
  // privileges: Supabase's grant-everything defaults are switched off before the schema is created
  assert.match(backup, /--file \/dump\/restore-prelude\.sql --file \/dump\/schema\.sql/);
  // nothing the restore or the counts print reaches the log: output discarded, errors sanitized
  assert.match(backup, /--file \/dump\/data-restore\.sql \\\n\s+>\/dev\/null 2>"\$WORK\/err\.txt"/);
  assert.doesNotMatch(backup, /cat "\$WORK\/counts|echo "\$mismatches"\s*$/m);
  // the restore target is the disposable local database only
  assert.match(backup, /LOCAL_DB="postgresql:\/\/postgres:postgres@127\.0\.0\.1:54322\/postgres"/);
  // production is reached by psql in exactly one place, q PROD, which runs one -c query
  const targets = [...backup.matchAll(/psql "\$([A-Z_]+)"/g)].map((m) => m[1]);
  assert.equal(targets.filter((t) => t === "DATABASE_URL").length, 1);
  assert.deepEqual([...new Set(targets)].sort(), ["DATABASE_URL", "LOCAL_DB"]);
  assert.match(
    backup,
    /pg sh -c 'psql "\$DATABASE_URL" -X -q -A -t -F "\|" -v ON_ERROR_STOP=1 -c "set search_path = pg_catalog; \$0"' "\$2"/,
  );
  // production is only read: every statement sent to it is a select
  assert.doesNotMatch(
    backup,
    /q PROD "(?!select|\$(COUNT|CATALOG|GRANTS|APP_TRIGGERS|DEFAULT_ACL|STORAGE_POLICY)_SQL)/,
  );
  for (const name of [
    "COUNT_SQL",
    "CATALOG_SQL",
    "GRANTS_SQL",
    "APP_TRIGGERS_SQL",
    "DEFAULT_ACL_SQL",
    "STORAGE_POLICY_SQL",
  ]) {
    // string literals (e.g. the 'CREATE OR REPLACE TRIGGER' text it outputs) are not statements
    const sql = (backup.match(new RegExp(`${name}="([^"]*(?:\\\\"[^"]*)*)"`))?.[1] ?? "").replace(
      /'[^']*'/g,
      "''",
    );
    assert.match(sql.trim(), /^select/i, name);
    assert.doesNotMatch(
      sql,
      /\b(insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/i,
      name,
    );
  }
});

test("the CLI's config file is found whichever format it writes (config.toml or config.jsonc)", () => {
  assert.match(backup, /supabase\/config\.jsonc/);
  assert.match(backup, /supabase\/config\.toml/);
});

test("restore.sh refuses a database that already has data, and restores all-or-nothing", () => {
  assert.match(restore, /already has \$existing profiles/);
  assert.match(restore, /--allow-nonempty/);
  assert.match(restore, /--single-transaction -v ON_ERROR_STOP=1/);
  assert.match(restore, /sha256sum -c/);
  assert.match(restore, /roles_unexpected_errors/);
  assert.match(restore, /--file "\$SQL_DIR\/restore-prelude\.sql" --file "\$SQL_DIR\/schema\.sql"/);
  assert.match(restore, /^set \+x/m);
});

const tool = (name: string) =>
  spawnSync(name, ["--version"], { encoding: "utf8", shell: false }).status === 0;

test(
  "the packing, encryption and restore tooling works end to end",
  { skip: !(tool("bash") && tool("gpg")) && "bash and gpg are needed", timeout: 120_000 },
  () => {
    const run = spawnSync("bash", ["tests/db-backup/self-test.sh"], {
      encoding: "utf8",
      timeout: 110_000,
    });
    const output = `${run.stdout}${run.stderr}`;
    assert.equal(run.status, 0, output);
    assert.match(output, /0 failed/);
    assert.doesNotMatch(output, /^FAIL/m, output);
  },
);
