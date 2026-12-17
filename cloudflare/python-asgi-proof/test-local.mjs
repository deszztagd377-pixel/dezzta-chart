import assert from "node:assert/strict";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";

const HOST = "127.0.0.1";
const PORT = 8787;
const BASE = `http://${HOST}:${PORT}`;
const STARTUP_TIMEOUT_MS = 90_000;
const TEST_TIMEOUT_MS = 8_000;

const child = spawn("uv", ["run", "pywrangler", "dev", "--ip", HOST, "--port", String(PORT), "--log-level", "error"], {
  cwd: new URL(".", import.meta.url), stdio: ["ignore", "pipe", "pipe"], detached: true,
});
let logs = "";
child.stdout.setEncoding("utf8");
child.stderr.setEncoding("utf8");
child.stdout.on("data", chunk => { logs += chunk; });
child.stderr.on("data", chunk => { logs += chunk; });

function timeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

async function waitForHealth() {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`pywrangler exited with ${child.exitCode}\n${logs}`);
    try {
      const response = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(1500) });
      if (response.ok) {
        assert.deepEqual(await response.json(), { status: "ok", scope: "isolated-proof" });
        return;
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error(`Local Worker startup timed out\n${logs}`);
}

function openWebSocket(url) {
  return timeout(new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    ws.addEventListener("open", () => resolve(ws), { once: true });
    ws.addEventListener("error", () => reject(new Error("WebSocket connection failed")), { once: true });
  }), TEST_TIMEOUT_MS, "WebSocket open");
}

async function roundTrip(payload, binary = false) {
  const ws = await openWebSocket(`ws://${HOST}:${PORT}/ws/echo`);
  try {
    const received = timeout(new Promise((resolve, reject) => {
      ws.addEventListener("message", event => resolve(event.data), { once: true });
      ws.addEventListener("error", () => reject(new Error("WebSocket transport error")), { once: true });
    }), TEST_TIMEOUT_MS, "WebSocket echo");
    ws.send(payload);
    const actual = await received;
    if (binary) assert.deepEqual(new Uint8Array(actual), payload);
    else assert.equal(actual, payload);
  } finally {
    ws.close(1000, "test-finished");
  }
}

async function testConcurrentIsolation() {
  const [left, right] = await Promise.all([
    openWebSocket(`ws://${HOST}:${PORT}/ws/echo`),
    openWebSocket(`ws://${HOST}:${PORT}/ws/echo`),
  ]);
  try {
    const waitForMessage = (ws, label) => timeout(new Promise((resolve, reject) => {
      ws.addEventListener("message", event => resolve(event.data), { once: true });
      ws.addEventListener("error", () => reject(new Error(`${label} WebSocket transport error`)), { once: true });
    }), TEST_TIMEOUT_MS, label);
    const leftReply = waitForMessage(left, "left concurrent echo");
    const rightReply = waitForMessage(right, "right concurrent echo");
    left.send("concurrent-client-left");
    right.send("concurrent-client-right");
    assert.equal(await leftReply, "concurrent-client-left");
    assert.equal(await rightReply, "concurrent-client-right");
  } finally {
    left.close(1000, "concurrency-test-finished");
    right.close(1000, "concurrency-test-finished");
  }
}

async function testReconnectAfterClientDisconnect() {
  const first = await openWebSocket(`ws://${HOST}:${PORT}/ws/echo`);
  try {
    const firstReply = timeout(new Promise((resolve, reject) => {
      first.addEventListener("message", event => resolve(event.data), { once: true });
      first.addEventListener("error", () => reject(new Error("first WebSocket transport error")), { once: true });
    }), TEST_TIMEOUT_MS, "pre-reconnect echo");
    first.send("before-reconnect");
    assert.equal(await firstReply, "before-reconnect");
  } finally {
    const closed = new Promise(resolve => first.addEventListener("close", resolve, { once: true }));
    first.close(1000, "reconnect-cycle");
    await timeout(closed, TEST_TIMEOUT_MS, "first WebSocket close");
  }

  const second = await openWebSocket(`ws://${HOST}:${PORT}/ws/echo`);
  try {
    const secondReply = timeout(new Promise((resolve, reject) => {
      second.addEventListener("message", event => resolve(event.data), { once: true });
      second.addEventListener("error", () => reject(new Error("reconnected WebSocket transport error")), { once: true });
    }), TEST_TIMEOUT_MS, "post-reconnect echo");
    second.send("after-reconnect");
    assert.equal(await secondReply, "after-reconnect");
  } finally {
    second.close(1000, "test-finished");
  }
}

async function testCloseCode() {
  const ws = await openWebSocket(`ws://${HOST}:${PORT}/ws/close`);
  const result = await timeout(new Promise(resolve => {
    ws.addEventListener("close", event => resolve({ code: event.code, reason: event.reason }), { once: true });
  }), TEST_TIMEOUT_MS, "server close");
  assert.deepEqual(result, { code: 1000, reason: "proof-complete" });
}

async function testUnknownRouteIsDenied() {
  const result = await timeout(new Promise((resolve, reject) => {
    const request = http.request({
      hostname: HOST,
      port: PORT,
      path: "/ws/not-a-route",
      method: "GET",
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
      },
    }, response => {
      response.resume();
      resolve({ statusCode: response.statusCode });
    });
    request.on("upgrade", socket => {
      socket.destroy();
      reject(new Error("Unknown WebSocket route completed an upgrade handshake"));
    });
    request.on("error", reject);
    request.end();
  }), TEST_TIMEOUT_MS, "unknown route handshake denial");
  assert.equal(result.statusCode, 403, "unknown WebSocket route must be denied before handshake");
  return result.statusCode;
}

try {
  await waitForHealth();
  console.log("PASS: local workerd HTTP health route");
  await roundTrip("dezzta-asgi-text");
  console.log("PASS: WebSocket text echo");
  await roundTrip(new Uint8Array([0, 1, 2, 127, 128, 255]), true);
  console.log("PASS: WebSocket binary echo");
  await testConcurrentIsolation();
  console.log("PASS: two concurrent WebSocket sessions remain isolated");
  await testReconnectAfterClientDisconnect();
  console.log("PASS: client reconnect after clean disconnect");
  await testCloseCode();
  console.log("PASS: server close code and reason");
  const unknownRouteStatus = await testUnknownRouteIsDenied();
  console.log(`PASS: unknown WebSocket route denied before handshake (HTTP ${unknownRouteStatus})`);
  assert.equal((await fetch(`${BASE}/health`)).status, 200);
  console.log("PASS: runtime remains healthy after client disconnect");
} catch (error) {
  console.error(error);
  console.error("Local Worker logs:\n" + logs);
  process.exitCode = 1;
} finally {
  try { process.kill(-child.pid, "SIGTERM"); } catch {}
  await timeout(new Promise(resolve => {
    if (child.exitCode !== null) resolve();
    else child.once("exit", resolve);
  }), 5_000, "pywrangler process-group shutdown").catch(() => {
    try { process.kill(-child.pid, "SIGKILL"); } catch {}
  });
}
