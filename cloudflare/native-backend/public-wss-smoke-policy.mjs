export function shouldDeferGlobalOffCleanup({ requireGlobalOff, requireSpotLive, requireCtraderLive }) {
  return requireGlobalOff === true && requireSpotLive === true && requireCtraderLive === true;
}
