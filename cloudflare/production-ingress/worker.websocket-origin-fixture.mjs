export default {
  async fetch(request) {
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
