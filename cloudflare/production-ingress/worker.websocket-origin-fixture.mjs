export default {
  async fetch(request) {
    const url = new URL(request.url);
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
