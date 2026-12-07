import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const HOST = "127.0.0.1";
const PORT = 8787;
const BASE = `http://${HOST}:${PORT}`;
const STARTUP_TIMEOUT_MS = 90_000;
const TEST_TIMEOUT_MS = 8_000;

const child = spawn("uv", ["run", "pywrangler", "dev", "--ip", HOST, "--port", String(PORT), "--log-level", "error"], {
  cwd: new URL(".", import.meta.url), stdio: ["ignore", "pipe", "pipe"],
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

async function testCloseCode() {
  const ws = await openWebSocket(`ws://${HOST}:${PORT}/ws/close`);
  const result = await timeout(new Promise(resolve => {
    ws.addEventListener("close", event => resolve({ code: event.code, reason: event.reason }), { once: true });
  }), TEST_TIMEOUT_MS, "server close");
  assert.deepEqual(result, { code: 1000, reason: "proof-complete" });
}

async function testUnknownRoute() {
  const outcome = await timeout(new Promise(resolve => {
    const ws = new WebSocket(`ws://${HOST}:${PORT}/ws/not-a-route`);
    ws.addEventListener("open", () => resolve("unexpected-open"), { once: true });
    ws.addEventListener("error", () => resolve("rejected"), { once: true });
    ws.addEventListener("close", () => resolve("rejected"), { once: true });
  }), TEST_TIMEOUT_MS, "unknown route rejection");
  assert.equal(outcome, "rejected");
}

try {
  await waitForHealth();
  console.log("PASS: local workerd HTTP health route");
  await roundTrip("dezzta-asgi-text");
  console.log("PASS: WebSocket text echo");
  await roundTrip(new Uint8Array([0, 1, 2, 127, 128, 255]), true);
  console.log("PASS: WebSocket binary echo");
  await testCloseCode();
  console.log("PASS: server close code and reason");
  await testUnknownRoute();
  console.log("PASS: unknown WebSocket route rejected");
  assert.equal((await fetch(`${BASE}/health`)).status, 200);
  console.log("PASS: runtime remains healthy after client disconnect");
} catch (error) {
  console.error(error);
  console.error("Local Worker logs:\n" + logs);
  process.exitCode = 1;
} finally {
  child.kill("SIGTERM");
  await timeout(new Promise(resolve => {
    if (child.exitCode !== null) resolve();
    else child.once("exit", resolve);
  }), 10_000, "pywrangler shutdown").catch(() => child.kill("SIGKILL"));
}
