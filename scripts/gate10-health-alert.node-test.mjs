import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../.github/workflows/gate10-health-alert.yml", import.meta.url), "utf8");

test("Gate 10 health monitor is scheduled and supports a non-mutating manual drill", () => {
  assert.match(workflow, /^  schedule:\n    - cron: ["']\*\/30 \* \* \* \*["']/m);
  assert.match(workflow, /workflow_dispatch:[\s\S]*?drill:[\s\S]*?default: false/);
  assert.match(workflow, /__gate10_controlled_health_drill__/);
  assert.match(workflow, /GATE10_HEALTH_URL/);
  assert.match(workflow, /case "\$URL" in https:/);
});

test("Unconfigured health URL skips normal probes but cannot silently pass a requested drill", () => {
  assert.match(workflow, /if \[ -z "\$\{URL:-\}" \]; then[\s\S]*?if \[ "\$DRILL" = "true" \]; then[\s\S]*?Controlled health drill requires GATE10_HEALTH_URL[\s\S]*?exit 1/);
  assert.match(workflow, /skipped without creating a false incident/);
  assert.match(workflow, /if: failure\(\) && env\.URL != ''/);
});

test("Gate 10 health monitor checks TLS, HTTP 200, valid JSON, and semantic health status", () => {
  assert.match(workflow, /openssl s_client/);
  assert.match(workflow, /openssl x509 -noout -checkend 1209600/);
  assert.match(workflow, /curl --proto '=https' --tlsv1\.2/);
  assert.match(workflow, /--output "\$BODY_FILE"/);
  assert.match(workflow, /test "\$CODE" = "200"/);
  assert.match(workflow, /json\.loads\(Path\(sys\.argv\[1\]\)\.read_text/);
  assert.match(workflow, /payload\.get\("status"\) != "ok"/);
  assert.match(workflow, /trap 'rm -f "\$BODY_FILE"' EXIT/);
});

test("Controlled drill preserves a configured non-default HTTPS port", () => {
  assert.match(workflow, /ORIGIN="\$\(python3 -c .*p\.netloc/);
  assert.match(workflow, /TARGET="\$ORIGIN\/__gate10_controlled_health_drill__"/);
});

test("Gate 10 alert is deduplicated, records recovery, and uses least-privilege issue permission", () => {
  assert.match(workflow, /permissions:\n  contents: read\n  issues: write/);
  assert.match(workflow, /gh issue list/);
  assert.match(workflow, /gh issue create/);
  assert.match(workflow, /gh issue comment/);
  assert.match(workflow, /gh issue close/);
  assert.match(workflow, /if: failure\(\)/);
  assert.match(workflow, /if: success\(\) && env\.URL !=/);
  assert.doesNotMatch(workflow, /secrets\.|CLOUDFLARE_API_TOKEN|D1_BACKUP_PASSPHRASE/);
});



test("Gate 10 health URL rejects userinfo, query, fragment and invalid authority", () => {
  assert.match(workflow, /urlsplit\(sys\.argv\[1\]\)/);
  assert.match(workflow, /parsed\.username is not None or parsed\.password is not None/);
  assert.match(workflow, /parsed\.query or parsed\.fragment/);
  assert.match(workflow, /1 <= port <= 65535/);
  assert.match(workflow, /port = parsed\.port if parsed\.port is not None else 443/);
});

test("controlled health drill requires the exact expected HTTP 404 before exercising alert delivery", () => {
  assert.match(workflow, /if \[ "\$DRILL" = "true" \]; then[\s\S]*?test "\$CODE" = "404"/);
  assert.match(workflow, /Controlled 404 observed; intentionally failing this run to exercise incident delivery/);
  assert.match(workflow, /exit 1[\s\S]*?test "\$CODE" = "200"/);
});
