export function shouldDeferGlobalOffCleanup({ requireGlobalOff, requireSpotLive }) {
  return requireGlobalOff === true && requireSpotLive === true;
}

export function shouldAssertAllFeedsRemainOff({ requireGlobalOff, hasSpotSmokeInputs }) {
  return requireGlobalOff !== true && hasSpotSmokeInputs !== true;
}
