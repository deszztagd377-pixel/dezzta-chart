const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

const CLOSE_TIMEOUT_MS = 1_000;

async function closeAndConfirm(socket) {
  if (!socket || socket.readyState === 3) return true;
  let resolveClosed;
  const closed = new Promise(resolve => { resolveClosed = resolve; });
  try { socket.addEventListener?.("close", () => resolveClosed(true), { once: true }); } catch {}
  try {
    if (socket.readyState < 2) socket.close(1012, "cTrader provider retired");
  } catch {
    return false;
  }
  if (socket.readyState === 3) return true;
  let timer;
  try {
    const timedOut = new Promise(resolve => { timer = setTimeout(() => resolve(false), CLOSE_TIMEOUT_MS); });
    await Promise.race([closed, timedOut]);
    return socket.readyState === 3;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Legacy cTrader Durable Object retained only so Global OFF can close any
 * downstream sessions left by an older deployment. It cannot create provider
 * connections, issue credentials, refresh OAuth, or start a market-data feed.
 */
export class CtraderMarketHub {
  constructor(ctx) {
    this.ctx = ctx;
  }

  health() {
    return {
      provider: "ctrader_open_api",
      status: "retired",
      connected: false,
      retired: true,
      readOnly: true,
      sequenceAvailable: false,
      lastError: null,
    };
  }

  async stopAll() {
    const sockets = typeof this.ctx?.getWebSockets === "function"
      ? this.ctx.getWebSockets()
      : [];
    const results = await Promise.all(sockets.map(closeAndConfirm));
    const failures = results.filter(result => result !== true).length;
    const confirmed = failures === 0;
    return {
      provider: "ctrader_open_api",
      stopped: confirmed,
      confirmed,
      retired: true,
      upstreamCloseConfirmed: true,
      legacyUpstreamState: "not_instantiated",
      closedSockets: results.length,
      downstreamCloseFailures: failures,
    };
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/health" && request.method === "GET") {
      return json(this.health());
    }
    if (url.pathname === "/internal/stop" && request.method === "POST") {
      const result = await this.stopAll();
      return json(result, result.confirmed ? 200 : 503);
    }
    return json({ error: "provider_retired" }, 410);
  }
}
