export function providerGateState({ configurationReady, enabled }) {
  if (enabled === false) return "ready_off";
  if (enabled !== true) return "unknown_fail_closed";
  return configurationReady === true ? "ready_on" : "blocked_fail_closed";
}
