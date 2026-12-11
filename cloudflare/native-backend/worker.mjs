const SERVICE = "dezzta-chart-native-backend";
const BUILD = "native-d1-foundation-2026-12-11";
const CATALOG_LIMIT = 500;

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function validDbBinding(value) {
  return value !== null && typeof value === "object" &&
    typeof value.prepare === "function" &&
    typeof value.batch === "function";
}

async function checkSchema(db) {
  const rows = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' " +
    "AND name IN ('instruments', 'provider_symbol_mappings', " +
    "'instrument_entitlements', 'websocket_tickets') ORDER BY name",
  ).all();
  const names = new Set((rows.results || []).map(row => row.name));
  return {
    ready: ["instruments", "provider_symbol_mappings",
      "instrument_entitlements", "websocket_tickets"].every(name => names.has(name)),
    tables: [...names].sort(),
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        status: "ok",
        service: SERVICE,
        build: BUILD,
        backend: "cloudflare-workers",
        dataPlane: "not_ready",
      });
    }

    if (url.pathname === "/ready" && request.method === "GET") {
      if (!validDbBinding(env?.DB)) {
        return json({ status: "not_ready", reason: "d1_binding_missing" }, 503);
      }
      try {
        const schema = await checkSchema(env.DB);
        if (!schema.ready) {
          return json({ status: "not_ready", reason: "d1_schema_incomplete", tables: schema.tables }, 503);
        }
        return json({
          status: "ready",
          service: SERVICE,
          storage: "d1",
          schema: "native-v1",
          liveProvider: false,
          websocket: "not_enabled",
        });
      } catch {
        return json({ status: "not_ready", reason: "d1_unavailable" }, 503);
      }
    }

    if (url.pathname === "/v1/biquote/instruments" && request.method === "GET") {
      if (!validDbBinding(env?.DB)) {
        return json({ error: "catalogue_unavailable" }, 503);
      }
      try {
        const result = await env.DB.prepare(
          "SELECT canonical_id AS canonicalId, asset_class AS assetClass, " +
          "instrument_type AS instrumentType, symbol, name, venue, " +
          "base_currency AS baseCurrency, quote_currency AS quoteCurrency " +
          "FROM instruments WHERE is_active = 1 " +
          "ORDER BY asset_class, symbol LIMIT ?",
        ).bind(CATALOG_LIMIT).all();
        return json({
          provider: "canonical-registry",
          dataset: "catalogue-metadata",
          count: result.results.length,
          instruments: result.results,
          quotesIncluded: false,
        });
      } catch {
        return json({ error: "catalogue_unavailable" }, 503);
      }
    }

    if (url.pathname === "/ws/biquote-quotes") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return json({ error: "websocket_upgrade_required" }, 426);
      }
      // No unauthenticated or synthetic socket is exposed. The real Firebase
      // ticket verifier and provider-backed Durable Object are the next gate.
      return json({
        error: "quote_stream_not_configured",
        providerConnected: false,
        syntheticFallback: false,
      }, 503);
    }

    return json({ error: "not_found" }, 404);
  },
};

export { checkSchema };
