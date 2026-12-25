import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../.github/workflows/d1-encrypted-offhost-backup.yml", import.meta.url), "utf8");

test("D1 off-host backup is manual-only and requires explicit owner confirmation", () => {
  assert.match(workflow, /^on:\n  workflow_dispatch:/m);
  assert.match(workflow, /confirm_remote_export:[\s\S]*?required: true[\s\S]*?default: false[\s\S]*?type: boolean/);
  assert.doesNotMatch(workflow, /^  (push|pull_request|schedule):/m);
  assert.match(workflow, /CONFIRM_REMOTE_EXPORT/);
  assert.match(workflow, /test "\$CONFIRM_REMOTE_EXPORT" = "true"/);
});

test("remote export uses the configured D1 database and a read-only dedicated token", () => {
  assert.match(workflow, /secrets\.CLOUDFLARE_D1_READ_TOKEN/);
  assert.match(workflow, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
  assert.match(workflow, /Account D1 Read only/);
  assert.match(workflow, /wrangler --config cloudflare\/native-backend\/wrangler\.jsonc d1 export dezzta-chart-native --remote/);
  assert.doesNotMatch(workflow, /d1 execute|migrations apply|wrangler deploy/);
});

test("backup uses owner-held key, authenticated encryption, and isolated restore verification", () => {
  assert.match(workflow, /secrets\.D1_BACKUP_PASSPHRASE/);
  assert.match(workflow, /at least 32 UTF-8 bytes/);
  assert.match(workflow, /encrypt_backup_file\(source, destination, key\)/);
  assert.match(workflow, /verify_encrypted_dump_file\(destination, key\)/);
  assert.match(workflow, /foreign_key_violations/);
  assert.match(workflow, /sha256sum/);
});

test("only ciphertext, checksum, and non-sensitive verification metadata are uploaded", () => {
  const removePlaintext = workflow.lastIndexOf('rm -f "$plaintext"');
  const upload = workflow.indexOf("Upload encrypted backup artifact only");
  assert.ok(removePlaintext > workflow.indexOf("encrypt_backup_file"), "plaintext must be removed after encryption");
  assert.ok(upload > removePlaintext, "upload must occur only after plaintext removal");
  const artifact = workflow.slice(upload);
  assert.match(artifact, /dezzta-d1-backup\.sql\.enc/);
  assert.match(artifact, /dezzta-d1-backup\.sql\.enc\.sha256/);
  assert.match(artifact, /dezzta-d1-backup-verification\.json/);
  assert.doesNotMatch(artifact, /dezzta-d1-export\.sql/);
  assert.match(artifact, /retention-days: 90/);
  assert.match(workflow, /permissions:\n  contents: read/);
});
