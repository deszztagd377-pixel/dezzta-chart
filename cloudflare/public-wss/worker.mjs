// Keep the public WSS entrypoint bound to the canonical, audited ingress implementation.
// This avoids a second proxy implementation drifting from production security fixes.
export { default, validateIngressRequest } from "../production-ingress/worker.mjs";
