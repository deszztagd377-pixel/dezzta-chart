export function shouldDeferGlobalOffCleanup({ requireGlobalOff, requireSpotLive, requireCtraderLive }) {
  return requireGlobalOff === true && requireSpotLive === true && requireCtraderLive === true;
}

export function shouldAssertAllFeedsRemainOff({ requireGlobalOff, hasSpotSmokeInputs, hasCtraderSmokeInputs }) {
  return requireGlobalOff !== true && hasSpotSmokeInputs !== true && hasCtraderSmokeInputs !== true;
}
