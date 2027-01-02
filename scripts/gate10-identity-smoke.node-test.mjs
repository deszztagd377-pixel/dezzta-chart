import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../.github/workflows/gate10-identity-smoke.yml", import.meta.url), "utf8");

test("Gate 10 identity smoke is manual, read-only, HTTPS-only, and enforces TLS 1.2", () => {
  assert.match(workflow, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^  (push|pull_request|schedule):/m);
  assert.match(workflow, /GATE10_AUTH_BASE_URL/);
  assert.match(workflow, /case "\$BASE_URL" in https:\/\//);
  assert.match(workflow, /local args=\(--proto '=https' --tlsv1\.2/);
  assert.match(workflow, /GET-only probes/);
  assert.doesNotMatch(workflow, /\/v1\/owner\/websocket\/server"[^\n]*POST|--request POST|--data/);
});

test("Gate 10 identity smoke defaults to the canonical production HTTP ingress", () => {
  assert.ok(workflow.includes("BASE_URL: ${{ vars.GATE10_AUTH_BASE_URL || 'https://dezzta-chart-http-ingress.deszztagd377.workers.dev' }}"));
});

test("Gate 10 identity smoke checks owner, non-owner, missing, malformed, revoked and expired tokens", () => {
  for (const name of ["GATE10_AUTH_OWNER_TOKEN", "GATE10_AUTH_OTHER_TOKEN", "GATE10_AUTH_REVOKED_TOKEN", "GATE10_AUTH_EXPIRED_TOKEN"]) {
    assert.ok(workflow.includes(name), `missing required secret ${name}`);
  }
  for (const expectation of [
    '"/v1/auth/session" "$TOKEN_OWNER" 200',
    '"/v1/owner/websocket/server" "$TOKEN_OWNER" 200',
    '"/v1/auth/session" "$TOKEN_OTHER" 200',
    '"/v1/owner/websocket/server" "$TOKEN_OTHER" 403',
    '"/v1/auth/session" "" 401',
    '"/v1/auth/session" "not.a.valid.firebase.token" 401',
    '"/v1/auth/session" "$TOKEN_REVOKED" 401',
    '"/v1/auth/session" "$TOKEN_EXPIRED" 401',
  ]) assert.ok(workflow.includes(expectation), `missing assertion: ${expectation}`);
  assert.match(workflow, /--output "\$body_file"/);
  assert.doesNotMatch(workflow, /--verbose|set -x|echo "\$TOKEN/);
});

test("Gate 10 identity smoke does not enable or disable market feeds", () => {
  assert.match(workflow, /No feed control was changed/);
  assert.doesNotMatch(workflow, /market-feeds\/on|market-feeds\/off|--request POST|--request PUT/);
});



test("Gate 10 identity smoke validates authenticated session and owner-control JSON contracts", () => {
  assert.match(workflow, /authenticated session response contract is invalid/);
  assert.match(workflow, /payload\.get\("authenticated"\) is not True/);
  assert.match(workflow, /"subject", "issuer", "audience"/);
  assert.match(workflow, /owner control response contract is invalid/);
  assert.match(workflow, /payload\.get\("schema_version"\) != 1/);
  assert.match(workflow, /type\(payload\.get\("enabled"\)\) is not bool/);
  assert.match(workflow, /type\(payload\.get\("revision"\)\) is not int/);
  assert.match(workflow, /rm -f "\$body_file"/);
  assert.ok(workflow.includes(String.raw`printf '%s %s\n'`), "HTTP status output must end with a newline");
});

test("Gate 10 identity smoke reports the exact missing secret names", () => {
  for (const mapping of [
    "TOKEN_OWNER) secret_name=GATE10_AUTH_OWNER_TOKEN ;;",
    "TOKEN_OTHER) secret_name=GATE10_AUTH_OTHER_TOKEN ;;",
    "TOKEN_REVOKED) secret_name=GATE10_AUTH_REVOKED_TOKEN ;;",
    "TOKEN_EXPIRED) secret_name=GATE10_AUTH_EXPIRED_TOKEN ;;",
  ]) assert.ok(workflow.includes(mapping), `missing explicit secret mapping: ${mapping}`);
  assert.ok(!workflow.includes("GATE10_AUTH_${name#TOKEN_}"), "obsolete computed secret label must not return");
});

test("Gate 10 identity smoke labels its runtime result with the correct gate number", () => {
  assert.ok(workflow.includes("Gate 10 runtime identity/revocation smoke passed."));
  assert.doesNotMatch(workflow, /Gate #20 runtime identity/);
});

test("Gate 10 identity base URL rejects userinfo, query, fragment and invalid ports", () => {
  assert.match(workflow, /urlsplit\(sys\.argv\[1\]\)/);
  assert.match(workflow, /parsed\.username is not None or parsed\.password is not None/);
  assert.match(workflow, /parsed\.query or parsed\.fragment/);
  assert.match(workflow, /1 <= port <= 65535/);
  assert.match(workflow, /GATE10_AUTH_BASE_URL must be HTTPS without userinfo, query, or fragment/);
});
