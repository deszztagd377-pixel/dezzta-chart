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

test("Gate 10 health monitor defaults to the deployed public WSS health endpoint", () => {
  assert.match(workflow, /URL: \$\{\{ vars\.GATE10_HEALTH_URL \|\| 'https:\/\/dezzta-chart-public-wss\.deszztagd377\.workers\.dev\/health' \}\}/);
  assert.match(workflow, /if \[ -z "\$\{URL:-\}" \]; then[\s\S]*?Gate 10 health probe requires GATE10_HEALTH_URL or the deployed public WSS default[\s\S]*?exit 1/);
  assert.match(workflow, /if: failure\(\) && env\.URL != ''/);
  assert.doesNotMatch(workflow, /skipped without creating a false incident/);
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

test("Gate 10 incident requires an authorized human acknowledgement and escalates once after 60 minutes", () => {
  assert.match(workflow, /Human acknowledgement: an OWNER, MEMBER, or COLLABORATOR must comment exactly \/ack/);
  assert.match(workflow, /author_association == "OWNER" or/);
  assert.match(workflow, /author_association == "MEMBER" or/);
  assert.match(workflow, /author_association == "COLLABORATOR"/);
  assert.match(workflow, /AGE_SECONDS.*-ge 3600/);
  assert.match(workflow, /GATE10_ESCALATION_POSTED/);
  assert.match(workflow, /ESCALATED.*= "0"/);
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

test("Gate 10 validates the current native D1 and Durable Object readiness contract", () => {
  assert.match(workflow, /required = \{[\s\S]*?"d1Migrations"[\s\S]*?"websocketServerEnabled"[\s\S]*?"legacyProviders"[\s\S]*?"ohlcv"/);
  assert.match(workflow, /payload\.get\("storage"\) != "d1"/);
  assert.match(workflow, /payload\.get\("schema"\) != "native-v2"/);
  assert.match(workflow, /payload\.get\("websocket"\) != "durable-object"/);
  assert.match(workflow, /readiness_contract=native_v2_d1_durable_object/);
  assert.doesNotMatch(workflow, /legacy_flat_contract|ctraderStatus|ctraderAccountIdValid/);
});

test("Gate 10 checks the D1 migration ledger and native Worker control booleans", () => {
  assert.match(workflow, /migrations = payload\.get\("d1Migrations"\)/);
  assert.match(workflow, /"appliedCount", "latestId"/);
  assert.match(workflow, /websocketServerEnabled/);
  assert.match(workflow, /biquoteSourceApproved/);
  assert.match(workflow, /ohlcv = payload\.get\("ohlcv"\)/);
  assert.match(workflow, /"serverEnabled", "sourceApproved", "providerTermsVerified"/);
  assert.match(workflow, /type\(ohlcv\.get\(field\)\) is not bool/);
});

test("Gate 10 validates Binance Spot readiness against its real approval and zero-cost flags", () => {
  for (const field of ["ingestEnabled", "sourceApproved", "providerTermsVerified", "zeroCostBillingVerified"]) {
    assert.ok(workflow.includes('"' + field + '": spot.get("' + field + '")'), "missing Binance Spot flag " + field);
  }
  assert.match(workflow, /type\(value\) is not bool/);
  assert.match(workflow, /Binance Spot readiness claims ready while a required gate is false/);
  assert.match(workflow, /Binance Spot readiness reason contradicts its configuration gates/);
  assert.match(workflow, /source_not_approved/);
  assert.match(workflow, /provider_terms_not_verified/);
  assert.match(workflow, /zero_cost_billing_not_verified/);
  assert.match(workflow, /market_data_disabled/);
});

test("Gate 10 accepts cTrader only as a retired legacy provider, never as an active provider", () => {
  assert.match(workflow, /legacy = payload\.get\("legacyProviders"\)/);
  assert.match(workflow, /legacy\.get\("ctrader"\) != "retired"/);
  assert.match(workflow, /ctrader_provider_status=retired/);
  assert.match(workflow, /if "ctrader" in payload/);
  assert.doesNotMatch(workflow, /ctrader_flags|ctraderConfigReady|ctrader_market_data_freshness/);
});

test("Gate 10 readiness probe is read-only and does not activate any provider", () => {
  assert.doesNotMatch(workflow, /market-feeds\/on|market-feeds\/off|--request POST|--request PUT/);
  assert.match(workflow, /\$ORIGIN\/ready/);
  assert.match(workflow, /spot_provider_status=/);
});

test("Gate 10 acknowledgement and escalation scan every paginated incident comment", () => {
  assert.match(workflow, /gh api --paginate --slurp "repos\/\$GH_REPO\/issues\/\$N\/comments\?per_page=100"/);
  assert.equal((workflow.match(/\[\.\[\]\[\]\s*\|\s*select\(/g) || []).length, 2);
});
