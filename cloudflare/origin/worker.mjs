const SERVICE = "dezzta-chart-wss-origin";
const BUILD = "origin-skeleton-2026-12-10";
const json = (body, status = 503) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  }
});

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health" || url.pathname === "/ready") {
      return json({
        service: SERVICE,
        build: BUILD,
        status: "not_ready",
        productionMarketData: false,
        reason: "backend_identity_ticket_entitlement_bridge_not_configured"
      }, 503);
    }
    return json({
      error: "origin_not_ready",
      service: SERVICE,
      build: BUILD,
      message: "Production origin is fail-closed until the verified backend bridge and runtime acceptance are installed."
    }, 503);
  }
};
