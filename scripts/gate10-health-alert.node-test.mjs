import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../.github/workflows/gate10-health-alert.yml", import.meta.url), "utf8");

const publicWssConfig = JSON.parse(await readFile(new URL("../cloudflare/public-wss/wrangler.jsonc", import.meta.url), "utf8"));
const originConfig = JSON.parse(await readFile(new URL("../cloudflare/origin/wrangler.jsonc", import.meta.url), "utf8"));
const httpIngressConfig = JSON.parse(await readFile(new URL("../cloudflare/http-ingress/wrangler.jsonc", import.meta.url), "utf8"));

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
  assert.match(workflow, /test\("\\?\(\?m\)\^\\\\s\*\/ack/);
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


test("Gate 10 checks backend readiness separately from process liveness", () => {
  assert.match(workflow, /READY_CODE=.*\$ORIGIN\/ready/);
  assert.match(workflow, /readiness_http_status=\$READY_CODE/);
  assert.match(workflow, /test "\$READY_CODE" = "200"/);
  assert.match(workflow, /payload\.get\("status"\) != "ready"/);
  assert.match(workflow, /required = \{"service", "storage", "schema", "websocket"\}/);
  assert.match(workflow, /payload\.get\("storage"\) != "d1"/);
  assert.match(workflow, /payload\.get\("schema"\) != "native-v2"/);
  assert.match(workflow, /payload\.get\("websocket"\) != "durable-object"/);
  assert.match(workflow, /for provider_name in \("spot", "ctrader"\):/);
  assert.match(workflow, /provider = payload\.get\(provider_name\)/);
  assert.match(workflow, /not isinstance\(provider, dict\)/);
  assert.match(workflow, /provider\.get\("status"\) not in \("ready", "blocked"\)/);
  assert.match(workflow, /provider\["reason"\] is not None and not isinstance\(provider\["reason"\], str\)/);
  assert.match(workflow, /provider_name\}_provider_status=/);
  assert.match(workflow, /provider_name\}_provider_reason=/);
});

test("Gate 10 accepts the deployed flat readiness contract without weakening provider gates", () => {
  assert.match(workflow, /legacy_flat_contract = \(/);
  assert.match(workflow, /"spotStatus" in payload and "ctraderStatus" in payload/);
  for (const field of [
    "spotIngestEnabled", "spotSourceApproved", "spotProviderTermsVerified",
    "spotZeroCostBillingVerified", "ctraderBindingConfigured", "ctraderEnabled",
    "ctraderCredentialsConfigured", "ctraderSourceApproved",
    "ctraderProviderTermsVerified", "ctraderZeroCostBillingVerified",
    "ctraderSymbolsConfigured", "ctraderReady",
  ]) assert.ok(workflow.includes(`payload.get("${field}")`), `missing legacy readiness field ${field}`);
  assert.match(workflow, /payload\.get\("ctraderAccountIdValid",\s*False\)/);
  assert.match(workflow, /readiness_contract=legacy_flat_fail_closed_compatibility/);
  assert.match(workflow, /type\(payload\.get\(field\)\) is not bool/);
  assert.match(workflow, /websocketServerEnabled/);
  assert.match(workflow, /ohlcvServerEnabled/);
});

test("Gate 10 readiness pins the expected native backend service identity", () => {
  assert.match(workflow, /payload\.get\("service"\) != "dezzta-chart-native-backend"/);
  assert.match(workflow, /unexpected backend service identity/);
});

test("Gate 10 rejects contradictory Binance Spot readiness and approval flags", () => {
  for (const field of ["ingestEnabled", "sourceApproved", "providerTermsVerified", "zeroCostBillingVerified"]) {
    assert.ok(workflow.includes(`"${field}": provider.get("${field}")`), `missing Binance Spot flag ${field}`);
  }
  assert.match(workflow, /type\(value\) is not bool/);
  assert.match(workflow, /Binance Spot readiness claims ready while a required gate is false/);
  assert.match(workflow, /Binance Spot readiness reason contradicts its configuration gates/);
  assert.match(workflow, /source_not_approved/);
  assert.match(workflow, /provider_terms_not_verified/);
  assert.match(workflow, /zero_cost_billing_not_verified/);
  assert.match(workflow, /market_data_disabled/);
});

test("Gate 10 readiness probe is read-only and does not activate either provider", () => {
  assert.doesNotMatch(workflow, /market-feeds\/on|market-feeds\/off|--request POST|--request PUT/);
  assert.match(workflow, /\$ORIGIN\/ready/);
  assert.match(workflow, /provider_name\}_provider_status=/);
});


test("Gate 10 reports cTrader market-data freshness separately from provider readiness", () => {
  assert.match(workflow, /freshness = provider\.get\("marketDataFresh"\)/);
  assert.match(workflow, /readiness = provider\.get\("marketDataReadiness"\)/);
  assert.match(workflow, /lastSpotEventAgeMs/);
  assert.match(workflow, /lastDepthEventAgeMs/);
  assert.match(workflow, /marketDataFreshnessThresholdMs/);
  assert.match(workflow, /ctrader_market_data_freshness=/);
  assert.match(workflow, /not_exposed/);
  assert.match(workflow, /cTrader freshness fields contradict each other/);
  assert.match(workflow, /spot_age > threshold or depth_age > threshold/);
  assert.match(workflow, /threshold is None or/);
  assert.match(workflow, /threshold == 0/);
  assert.match(workflow, /not isinstance\(value, int\) or isinstance\(value, bool\) or value < 0/);
});


test("Gate 10 exposes cTrader depth completeness and sequence capability without overstating either", () => {
  assert.match(workflow, /depth_sequence_available = provider\.get\("depthSequenceAvailable"\)/);
  assert.match(workflow, /depth_integrity = provider\.get\("depthIntegrity"\)/);
  assert.match(workflow, /depth_snapshot_complete = provider\.get\("depthSnapshotComplete"\)/);
  assert.match(workflow, /ctrader_depth_sequence_available=/);
  assert.match(workflow, /ctrader_depth_snapshot_complete=/);
  assert.match(workflow, /ctrader_depth_integrity=/);
  assert.match(workflow, /provider_sequence_unavailable/);
  assert.match(workflow, /cTrader depth sequence fields contradict each other/);
});


test("Gate 10 rejects contradictory cTrader depth sequence and snapshot state", () => {
  assert.match(workflow, /depth_sequence_available is False and depth_integrity == "sequence_valid"/);
  assert.match(workflow, /depth_snapshot_complete is True and depth_integrity == "resync_required"/);
  assert.match(workflow, /provider does not expose/);
  assert.match(workflow, /snapshot completeness contradicts resync-required state/);
});


test("Gate 10 acknowledgement and escalation scan every paginated incident comment", () => {
  assert.match(workflow, /gh api --paginate --slurp "repos\/\$GH_REPO\/issues\/\$N\/comments\?per_page=100"/);
  assert.equal((workflow.match(/\.\[\]\[\] \| select\(/g) || []).length, 2);
});


test("Gate 10 cTrader provider status must agree with every source, account, binding and zero-cost gate", () => {
  assert.match(workflow, /ctrader_flags = \{/);
  for (const field of [
    "bindingConfigured", "enabled", "credentialsConfigured", "accountIdValid",
    "sourceApproved", "providerTermsVerified", "zeroCostBillingVerified", "symbolsConfigured", "ready",
  ]) assert.ok(workflow.includes(`"${field}": provider.get("${field}")`), `missing cTrader gate ${field}`);
  assert.match(workflow, /ctrader_config_ready = all\(ctrader_flags\[key\] for key in/);
  assert.match(workflow, /cTrader ready flag contradicts its configuration gates/);
  assert.match(workflow, /expected_ctrader_reason = \(/);
  assert.match(workflow, /cTrader readiness reason contradicts its configuration gates/);
});

test("Gate 10 cTrader freshness requires the exact observed-depth readiness state", () => {
  assert.match(workflow, /allowed_readiness = \{/);
  assert.match(workflow, /"spot_and_depth_observed", "provider_data_stale"/);
  assert.match(workflow, /"waiting_for_depth_delta", "waiting_for_spot_quote"/);
  assert.match(workflow, /readiness != "spot_and_depth_observed"/);
  assert.match(workflow, /readiness == "spot_and_depth_observed" and freshness is not True/);
  assert.match(workflow, /readiness claims observed market data without fresh status/);
});


test("Gate 10 observability keeps redacted sampled logs and traces on the WSS path without persistence", () => {
  for (const [name, config] of [["public WSS", publicWssConfig], ["origin", originConfig]]) {
    const observability = config.observability;
    assert.equal(observability?.enabled, true, `${name} observability must remain enabled`);
    assert.equal(observability?.redact_query_string, true, `${name} must redact query strings`);
    for (const channel of ["logs", "traces"]) {
      assert.equal(observability?.[channel]?.enabled, true, `${name} ${channel} must remain enabled`);
      assert.equal(observability[channel].head_sampling_rate, 0.01, `${name} ${channel} sampling must remain bounded at 1%`);
      assert.equal(observability[channel].persist, false, `${name} ${channel} persistence must remain disabled`);
    }
  }
  assert.equal(httpIngressConfig.observability?.enabled, false, "HTTP ingress observability remains explicitly off");
});
