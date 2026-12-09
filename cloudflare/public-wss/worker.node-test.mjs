import assert from "node:assert/strict";
import test from "node:test";
import publicWorker, { validateIngressRequest as publicValidate } from "./worker.mjs";
import ingressWorker, { validateIngressRequest as ingressValidate } from "../production-ingress/worker.mjs";

test("public WSS Worker delegates to the canonical production ingress implementation", () => {
  assert.equal(publicWorker, ingressWorker);
  assert.equal(publicValidate, ingressValidate);
});
