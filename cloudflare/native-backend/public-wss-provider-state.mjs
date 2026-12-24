export function providerGateState({ configurationReady, enabled }) {
  if (configurationReady !== true) return "blocked_fail_closed";
  return enabled === true ? "ready_on" : "ready_off";
}
