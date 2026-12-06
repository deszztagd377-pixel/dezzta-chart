import assert from "node:assert/strict";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:8787";

const healthResponse = await fetch(`${baseUrl}/health`);
assert.equal(healthResponse.status, 200);
assert.deepEqual(await healthResponse.json(), {
  status: "ok",
  mode: "synthetic_only",
  runtime: "cloudflare_python_workers",
});

const socketUrl = baseUrl.replace(/^http:/, "ws:").replace(/^https:/, "wss:") + "/ws/proof";
const socket = new WebSocket(socketUrl);

function nextMessage(target, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("WebSocket message timeout")), timeoutMs);
    target.addEventListener(
      "message",
      (event) => {
        clearTimeout(timer);
        resolve(String(event.data));
      },
      { once: true },
    );
    target.addEventListener(
      "error",
      () => {
        clearTimeout(timer);
        reject(new Error("WebSocket transport error"));
      },
      { once: true },
    );
  });
}

const opened = new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener(
    "error",
    () => reject(new Error("WebSocket handshake failed")),
    { once: true },
  );
});
const readyMessage = nextMessage(socket);
await opened;
assert.deepEqual(JSON.parse(await readyMessage), {
  type: "ready",
  mode: "synthetic_only",
  protocolVersion: 1,
});

const echoMessage = nextMessage(socket);
socket.send("asgi-roundtrip");
assert.deepEqual(JSON.parse(await echoMessage), {
  type: "echo",
  payload: "asgi-roundtrip",
});

const oversizedClose = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Oversize close timeout")), 5000);
  socket.addEventListener(
    "close",
    (event) => {
      clearTimeout(timer);
      resolve(event);
    },
    { once: true },
  );
});
socket.send("x".repeat(1025));
const closeEvent = await oversizedClose;
assert.equal(closeEvent.code, 1009);

console.log("FastAPI ASGI Worker health, HTTP 101 WebSocket, echo and frame-bound checks: PASS");
