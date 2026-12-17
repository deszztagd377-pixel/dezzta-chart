// Keep the public WSS entrypoint bound to the canonical, audited ingress implementation.
export { default, validateIngressRequest } from "../production-ingress/worker.mjs";
