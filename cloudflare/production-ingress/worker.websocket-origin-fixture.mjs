export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/ws/market-data" ||
        url.searchParams.get("seriesKey") !== "synthetic:DEMO:WSS:1m") {
      return new Response("Unexpected upstream route", { status: 404 });
    }
    if (request.headers.get("Authorization") !== "Bearer proxy-transport-test") {
      return new Response("Missing proxy authorization", { status: 401 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected Upgrade: websocket", { status: 426 });
    }

    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    server.addEventListener("message", (event) => {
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
