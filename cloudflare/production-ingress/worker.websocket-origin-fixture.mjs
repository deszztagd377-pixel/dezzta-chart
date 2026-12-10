export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return new Response(JSON.stringify({
        status: "ok",
        service: "service-binding-origin-fixture",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }

    if (url.pathname === "/v1/auth/websocket-ticket" && request.method === "POST") {
      if (request.headers.get("Authorization") !== "Bearer service-binding-firebase-token") {
        return new Response("Missing ticket-exchange bearer", { status: 401 });
      }
      if (request.headers.get("Origin") !== "https://chart-client.example.net") {
        return new Response("Browser Origin was not preserved", { status: 403 });
      }
      let payload;
      try { payload = await request.json(); } catch {
        return new Response("Invalid ticket payload", { status: 400 });
      }
      if (!payload || typeof payload.series !== "object" || payload.series === null) {
        return new Response("Missing canonical series", { status: 422 });
      }
      return new Response(JSON.stringify({
        ticket: "service-binding-single-use-ticket-fixture",
        expiresIn: 90,
        purpose: "market-data",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }

    if (url.pathname === "/v1/owner/websocket/server" &&
        (request.method === "GET" || request.method === "POST")) {
      if (request.headers.get("Authorization") !== "Bearer service-binding-owner-token") {
        return new Response("Missing owner bearer", { status: 401 });
      }
      let enabled = false;
      if (request.method === "POST") {
        let payload;
        try { payload = await request.json(); } catch {
          return new Response("Invalid owner payload", { status: 400 });
        }
        if (!payload || typeof payload.enabled !== "boolean") {
          return new Response("Invalid owner payload", { status: 422 });
        }
        enabled = payload.enabled;
      }
      return new Response(JSON.stringify({
        schema_version: 1,
        enabled,
        revision: request.method === "POST" ? 2 : 1,
        updatedAtMs: 1000,
        scope: "shared",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }

    const seriesKey = url.searchParams.get("seriesKey");
    const maximumKeyProbe = seriesKey === "a".repeat(128);
    if (url.pathname !== "/ws/market-data" ||
        (seriesKey !== "synthetic:DEMO:WSS:1m" && !maximumKeyProbe)) {
      return new Response("Unexpected upstream route", { status: 404 });
    }
    if (maximumKeyProbe) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected Upgrade: websocket", { status: 426 });
      }
      const [probeClient, probeServer] = Object.values(new WebSocketPair());
      probeServer.accept();
      return new Response(null, { status: 101, webSocket: probeClient });
    }
    if (request.headers.get("Authorization") !== "Bearer proxy-transport-test") {
      return new Response("Missing proxy authorization", { status: 401 });
    }
    if (request.headers.get("Origin") !== "https://chart-client.example.net") {
      return new Response("Browser Origin was not preserved", { status: 403 });
    }
    for (const name of [
      "forwarded",
      "x-forwarded-for",
      "x-forwarded-host",
      "x-forwarded-proto",
      "x-real-ip",
      "cookie",
      "x-dezzta-internal",
    ]) {
      if (request.headers.has(name)) {
        return new Response(`Spoofed proxy header was forwarded: ${name}`, { status: 400 });
      }
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected Upgrade: websocket", { status: 426 });
    }

    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    server.addEventListener("message", (event) => {
      if (String(event.data) === "__close_origin__") {
        server.close(1012, "origin restart");
        return;
      }
      server.send(JSON.stringify({
        type: "echo",
        data: String(event.data),
      }));
    });

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  },
};
