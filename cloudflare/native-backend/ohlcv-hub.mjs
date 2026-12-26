import { normalizeOhlcvSeriesIdentity, validateOhlcvBarV1 } from "./ohlcv-contract.mjs";

const AUTH_TIMEOUT_MS = 5_000;
const TICKET_TTL_MS = 90_000;
const ACK_LEASE_MS = 300_000;
const ACK_LEASE_RENEW_WINDOW_MS = 120_000;
const MAX_ACTIVE_SOCKETS = 15;
const MAX_CONSUMERS_PER_SERIES = 10;
const MAX_DAILY_ESTIMATED_SQL_WRITES = 60_000;
const MAX_REPLAY_EVENTS = 4_096;
const MAX_PENDING_ACKS = 256;
const MAX_OUTBOX_EVENTS = 100_000;
const MAX_SNAPSHOT_BARS = 5_000;
const MAX_BAR_ROWS = 100_000;
const MAX_I64 = 9223372036854775807n;

function compareUnsignedDecimalStrings(left, right) {
  if (left.length !== right.length) return left.length < right.length ? -1 : 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

export function isStaleOhlcvRevision(previous, next) {
  if (!previous || !next) return false;
  const eventOrder = compareUnsignedDecimalStrings(next.tsEventNs, previous.tsEventNs);
  if (eventOrder < 0) return true;
  if (eventOrder > 0) return false;
  const receiveOrder = compareUnsignedDecimalStrings(next.tsReceivedNs, previous.tsReceivedNs);
  if (receiveOrder < 0) return true;
  if (receiveOrder > 0) return false;
  return next.sequenceOrigin === previous.sequenceOrigin && next.sequence <= previous.sequence;
}

export function withAckLeaseExpiry(attachment, lease) {
  if (!attachment || typeof attachment !== "object" || !lease || !Number.isFinite(lease.expiresAtMs)) return attachment;
  return { ...attachment, ackLeaseExpiresAtMs: lease.expiresAtMs };
}

export function nextOhlcvAlarmAt(attachments, now = Date.now()) {
  const deadlines = [];
  for (const attachment of attachments) {
    if (!attachment || typeof attachment !== "object") continue;
    if (attachment.authorized !== true) deadlines.push((attachment.connectedAtMs ?? now) + AUTH_TIMEOUT_MS);
    else if (attachment.subscribed === true && Number.isFinite(attachment.ackLeaseExpiresAtMs)) deadlines.push(attachment.ackLeaseExpiresAtMs);
  }
  if (!deadlines.length) return null;
  return Math.max(now + 100, Math.min(...deadlines));
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}
function canonicalJson(value) { return JSON.stringify(canonicalize(value)); }
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
function cursor(value, { allowZero = true } = {}) {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(value) || BigInt(value) > MAX_I64 ||
      (!allowZero && value === "0")) throw new TypeError("Invalid durable OHLCV cursor");
  return value;
}
function readJson(value, maxBytes = 16_384) {
  if (typeof value !== "string" || value.length > maxBytes) throw new TypeError("Invalid OHLCV control frame");
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new TypeError("OHLCV control frame must be an object");
  return parsed;
}
function identityWithOptionalKey(value) {
  const seriesKey = value?.seriesKey;
  const identity = normalizeOhlcvSeriesIdentity(value);
  return { identity, seriesKey };
}
function makeSeries(identity, seriesKey) {
  return seriesKey === undefined ? identity : { ...identity, seriesKey };
}
function nowNs() { return (BigInt(Date.now()) * 1_000_000n).toString(); }
function safeSend(socket, value) {
  if (socket.readyState !== 1) return false;
  try {
    socket.send(typeof value === "string" ? value : JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
function safeClose(socket, code, reason) {
  try { socket.close(code, reason.slice(0, 120)); } catch {}
}

const SOCKET_CLOSE_CONFIRM_TIMEOUT_MS = 1_000;

async function closeWebSocketAndConfirm(socket, code, reason) {
  if (!socket || socket.readyState === 3) return true;
  let timeoutId;
  const closeEvent = new Promise(resolve => {
    try { socket.addEventListener?.("close", () => resolve(true), { once: true }); }
    catch {}
  });
  try {
    if (socket.readyState < 2) safeClose(socket, code, reason);
  } catch {
    return false;
  }
  if (socket.readyState === 3) return true;
  const timedOut = new Promise(resolve => {
    timeoutId = setTimeout(() => resolve(false), SOCKET_CLOSE_CONFIRM_TIMEOUT_MS);
  });
  await Promise.race([closeEvent, timedOut]);
  clearTimeout(timeoutId);
  return socket.readyState === 3;
}

export class OhlcvHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.mappingCache = new Map();
    this.lifecycleGeneration = 0;
    this.shutdownInProgress = false;
    this.stopPromise = null;
    this.sql.exec("CREATE TABLE IF NOT EXISTS ohlcv_bars (series_key TEXT NOT NULL, ts_start_ns TEXT NOT NULL, payload TEXT NOT NULL, updated_cursor INTEGER NOT NULL, PRIMARY KEY(series_key, ts_start_ns))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ohlcv_outbox (cursor INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, series_key TEXT NOT NULL, series_json TEXT NOT NULL, bar_json TEXT NOT NULL, created_at_ms INTEGER NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS ohlcv_outbox_series_cursor ON ohlcv_outbox(series_key, cursor)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ohlcv_state (state_key TEXT PRIMARY KEY NOT NULL, int_value INTEGER NOT NULL)");
    this.sql.exec("INSERT OR IGNORE INTO ohlcv_state(state_key,int_value) VALUES ('retention_floor',0),('last_ingest_at_ms',0)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ohlcv_ack_fences (subject_id TEXT NOT NULL, series_key TEXT NOT NULL, fencing_token INTEGER NOT NULL, PRIMARY KEY(subject_id,series_key))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ohlcv_ack_leases (subject_id TEXT NOT NULL, series_key TEXT NOT NULL, lease_id TEXT NOT NULL, fencing_token INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL, PRIMARY KEY(subject_id,series_key))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ohlcv_ack_receipts (subject_id TEXT NOT NULL, series_key TEXT NOT NULL, committed_cursor INTEGER NOT NULL, event_id TEXT NOT NULL, event_digest TEXT NOT NULL, stream_id TEXT NOT NULL, sequence INTEGER NOT NULL, receipt_version INTEGER NOT NULL, fencing_token INTEGER NOT NULL, updated_at_ms INTEGER NOT NULL, PRIMARY KEY(subject_id,series_key))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ohlcv_ack_pending (stream_id TEXT NOT NULL, sequence INTEGER NOT NULL, subject_id TEXT NOT NULL, series_key TEXT NOT NULL, cursor INTEGER NOT NULL, event_id TEXT NOT NULL, event_digest TEXT NOT NULL, PRIMARY KEY(stream_id,sequence))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ohlcv_daily_usage (day_utc TEXT PRIMARY KEY NOT NULL, estimated_rows INTEGER NOT NULL, exhausted INTEGER NOT NULL DEFAULT 0)");
  }

  rows(statement, ...args) { return this.sql.exec(statement, ...args).toArray(); }
  one(statement, ...args) { return this.rows(statement, ...args)[0] ?? null; }


  activeSockets() {
    // Cloudflare may retain CLOSED sockets in getWebSockets(); never inspect their attachments.
    return this.ctx.getWebSockets().filter(socket => socket.readyState !== 3);
  }

  reserveDailyRows(estimatedRows) {
    // Reject a single reservation larger than the entire daily safety budget before
    // the INSERT path: SQLite's UPSERT WHERE clause only constrains conflicts.
    if (!Number.isSafeInteger(estimatedRows) || estimatedRows < 1 || estimatedRows > MAX_DAILY_ESTIMATED_SQL_WRITES) return false;
    const day = new Date().toISOString().slice(0, 10);
    const current = this.one("SELECT estimated_rows AS estimatedRows,exhausted FROM ohlcv_daily_usage WHERE day_utc=?", day);
    if (current?.exhausted === 1) return false;
    const result = this.one(
      "INSERT INTO ohlcv_daily_usage(day_utc,estimated_rows,exhausted) VALUES(?,?,0) " +
      "ON CONFLICT(day_utc) DO UPDATE SET estimated_rows=estimated_rows+excluded.estimated_rows " +
      "WHERE exhausted=0 AND estimated_rows+excluded.estimated_rows<=? RETURNING estimated_rows AS estimatedRows",
      day, estimatedRows, MAX_DAILY_ESTIMATED_SQL_WRITES,
    );
    if (result) return true;
    this.sql.exec("UPDATE ohlcv_daily_usage SET exhausted=1 WHERE day_utc=?", day);
    for (const socket of this.activeSockets()) safeClose(socket, 1013, "Zero-cost daily OHLCV quota guard reached; retry after UTC reset");
    return false;
  }

  async serverEnabled() {
    if (!this.env?.DB) return false;
    const row = await this.env.DB.prepare("SELECT enabled FROM ohlcv_server_control WHERE id=1").first();
    return row?.enabled === 1;
  }

  async isEntitled(subject, identity) {
    if (!this.env?.DB) return false;
    const validAtNs = nowNs();
    const row = await this.env.DB.prepare(
      "SELECT m.raw_symbol AS rawSymbol FROM ohlcv_provider_mappings m " +
      "JOIN instruments i ON i.canonical_id=m.canonical_id " +
      "JOIN instrument_entitlements e ON e.canonical_id=i.canonical_id " +
      "WHERE m.provider=? AND m.dataset=? AND m.publisher_id=? AND m.instrument_id=? " +
      "AND m.raw_symbol=? AND m.series_type=? AND m.canonical_id=? AND m.bucket_policy=? " +
      "AND m.calendar_id=? AND m.calendar_version=? AND m.valid_from_ns<=? " +
      "AND (m.valid_to_ns IS NULL OR m.valid_to_ns>?) AND i.is_active=1 " +
      "AND e.subject_id=? AND e.status='active' LIMIT 1",
    ).bind(identity.provider, identity.dataset, identity.publisherId, identity.instrumentId,
      identity.rawSymbol, identity.seriesType, identity.canonicalInstrumentId, identity.bucketPolicy,
      identity.calendarId, identity.calendarVersion, validAtNs, validAtNs, subject).first();
    return row?.rawSymbol === identity.rawSymbol;
  }

  async consumeTicket(ticket, identity, origin) {
    if (typeof ticket !== "string" || ticket.length < 40 || ticket.length > 128 || !/^[A-Za-z0-9_-]+$/.test(ticket)) return null;
    const ticketHash = await sha256(ticket);
    const now = Date.now();
    const identityJson = canonicalJson(identity);
    const validAtNs = (BigInt(now) * 1_000_000n).toString();
    const row = await this.env.DB.prepare(
      "UPDATE ohlcv_websocket_tickets SET consumed_at_ms=? " +
      "WHERE ticket_hash=? AND purpose='market-data' AND series_identity_json=? " +
      "AND origin=? AND expires_at_ms>? AND consumed_at_ms IS NULL " +
      "AND EXISTS (SELECT 1 FROM instrument_entitlements e JOIN instruments i ON i.canonical_id=e.canonical_id " +
      "WHERE e.subject_id=ohlcv_websocket_tickets.subject_id AND e.canonical_id=ohlcv_websocket_tickets.canonical_id " +
      "AND e.status='active' AND i.is_active=1) " +
      "AND EXISTS (SELECT 1 FROM ohlcv_provider_mappings m WHERE m.canonical_id=ohlcv_websocket_tickets.canonical_id " +
      "AND m.provider=? AND m.dataset=? AND m.publisher_id=? AND m.instrument_id=? AND m.raw_symbol=? " +
      "AND m.series_type=? AND m.bucket_policy=? AND m.calendar_id=? AND m.calendar_version=? " +
      "AND m.valid_from_ns<=? AND (m.valid_to_ns IS NULL OR m.valid_to_ns>?)) " +
      "RETURNING subject_id, canonical_id",
    ).bind(now, ticketHash, identityJson, origin, now, identity.provider, identity.dataset,
      identity.publisherId, identity.instrumentId, identity.rawSymbol, identity.seriesType,
      identity.bucketPolicy, identity.calendarId, identity.calendarVersion, validAtNs, validAtNs).first();
    if (!row || row.canonical_id !== identity.canonicalInstrumentId) return null;
    return row.subject_id;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/stop" && request.method === "POST") {
      if (this.stopPromise) {
        const result = await this.stopPromise;
        return json(result.body, result.status);
      }
      this.lifecycleGeneration = (this.lifecycleGeneration ?? 0) + 1;
      this.shutdownInProgress = true;
      const operation = (async () => {
        try {
          const sockets = this.activeSockets();
          for (const socket of sockets) {
            const a = socket.deserializeAttachment();
            if (a?.subscribed && a.ackLeaseId) {
              this.sql.exec("DELETE FROM ohlcv_ack_leases WHERE subject_id=? AND series_key=? AND lease_id=? AND fencing_token=?",
                a.subjectId, a.seriesKey, a.ackLeaseId, a.fencingToken);
              this.sql.exec("DELETE FROM ohlcv_ack_pending WHERE stream_id=?", a.streamId);
            }
          }
          const closeResults = await Promise.all(sockets.map(socket =>
            closeWebSocketAndConfirm(socket, 1012, "OHLCV Server Master is OFF"),
          ));
          const afterClose = this.activeSockets();
          const remaining = afterClose.filter(socket => socket.readyState < 2).length;
          const closing = afterClose.filter(socket => socket.readyState === 2).length;
          const confirmed = closeResults.every(Boolean) && afterClose.length === 0;
          await this.refreshAuthAlarm();
          return {
            status: confirmed ? 200 : 503,
            body: { stopped: confirmed, confirmed, closeRequested: sockets.length, remaining, closing },
          };
        } finally {
          this.shutdownInProgress = false;
        }
      })();
      this.stopPromise = operation;
      try {
        const result = await operation;
        return json(result.body, result.status);
      } finally {
        if (this.stopPromise === operation) this.stopPromise = null;
      }
    }
    if (url.pathname === "/internal/ingest" && request.method === "POST") return this.ingest(request);
    if (url.pathname === "/internal/snapshot" && request.method === "POST") return this.snapshot(request);
    if (url.pathname !== "/connect" || request.method !== "GET") return json({ error: "not_found" }, 404);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "websocket_upgrade_required" }, 426);
    if (!(await this.serverEnabled())) return json({ error: "ohlcv_server_disabled" }, 503);
    if (this.activeSockets().length >= MAX_ACTIVE_SOCKETS) return json({ error: "ohlcv_connection_capacity_reached" }, 503);
    const origin = request.headers.get("Origin") || "native";
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, ["pending-auth"]);
    server.serializeAttachment({ authorized: false, connectedAtMs: Date.now(), origin });
    await this.refreshAuthAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  async refreshAuthAlarm() {
    // Only OPEN/CONNECTING sockets need auth/ACK alarms; CLOSING sockets are already draining.
    const attachments = this.activeSockets()
      .filter(socket => socket.readyState < 2)
      .map(socket => socket.deserializeAttachment());
    const nextAlarm = nextOhlcvAlarmAt(attachments);
    if (nextAlarm === null) { await this.ctx.storage.deleteAlarm(); return; }
    await this.ctx.storage.setAlarm(nextAlarm);
  }

  async alarm() {
    const now = Date.now();
    for (const socket of this.activeSockets().filter(socket => socket.readyState < 2)) {
      const a = socket.deserializeAttachment();
      if (a?.authorized !== true && now - (a?.connectedAtMs ?? now) >= AUTH_TIMEOUT_MS) safeClose(socket, 4401, "OHLCV authentication timeout");
      if (a?.authorized === true && a.subscribed === true && a.ackLeaseExpiresAtMs <= now) safeClose(socket, 1013, "OHLCV ACK lease expired; reconnect for a fresh snapshot");
    }
    await this.refreshAuthAlarm();
  }

  async webSocketMessage(socket, message) {
    if (socket.readyState !== 1) return;
    const a = socket.deserializeAttachment();
    if (!a || typeof message !== "string" || message.length > 16_384) {
      safeClose(socket, 4400, "Invalid OHLCV control frame"); return;
    }
    if (a.authorized !== true) {
      await this.authenticateSocket(socket, a, message);
      return;
    }
    if (message === "ping") {
      if (!(await this.serverEnabled()) || !(await this.isEntitled(a.subjectId, a.identity))) {
        safeClose(socket, 1012, "OHLCV service disabled or entitlement revoked"); return;
      }
      if (a.subscribed) {
        if (!this.renewAckLease(a)) { safeClose(socket, 1013, "OHLCV ACK lease lost"); return; }
        socket.serializeAttachment({ ...a, ackLeaseExpiresAtMs: Date.now() + ACK_LEASE_MS });
      }
      safeSend(socket, { type: "market_data.pong", version: 1 });
      return;
    }
    let payload;
    try { payload = readJson(message); } catch { safeClose(socket, 4400, "Invalid OHLCV control JSON"); return; }
    if (payload.type === "market_data.subscribe") {
      await this.subscribe(socket, a, payload); return;
    }
    if (payload.type === "market_data.ack") {
      await this.acknowledge(socket, a, payload); return;
    }
    if (payload.type === "auth.renew") {
      await this.renewAuthentication(socket, a, payload); return;
    }
    safeClose(socket, 1008, "Unsupported OHLCV client message");
  }

  async authenticateSocket(socket, attachment, rawMessage) {
    let auth;
    try { auth = readJson(rawMessage); } catch { safeClose(socket, 4400, "Invalid OHLCV authentication frame"); return; }
    if (auth.type !== "auth" || typeof auth.canonicalInstrumentId !== "string" || !auth.series) {
      safeClose(socket, 4401, "OHLCV authentication ticket required"); return;
    }
    let identity;
    try { identity = normalizeOhlcvSeriesIdentity({ ...auth.series, canonicalInstrumentId: auth.canonicalInstrumentId }); }
    catch { safeClose(socket, 4400, "Invalid OHLCV ticket identity"); return; }
    if (!(await this.serverEnabled())) { safeClose(socket, 1012, "OHLCV Server Master is OFF"); return; }
    let subject;
    try { subject = await this.consumeTicket(auth.ticket, identity, attachment.origin); }
    catch { safeClose(socket, 1013, "OHLCV ticket protection unavailable"); return; }
    if (!subject) { safeClose(socket, 4401, "OHLCV ticket invalid, expired, reused or revoked"); return; }
    const next = { ...attachment, authorized: true, subjectId: subject, identity, seriesKey: await sha256(canonicalJson(identity)), connectedAtMs: Date.now(), subscribed: false };
    socket.serializeAttachment(next);
    safeSend(socket, {
      type: "market_data.status", version: 1, dataset: identity.dataset, schema: "ohlcv",
      instruments: [identity.rawSymbol],
      quality: { state: "unavailable", lastEventTsNs: null, lastReceiveTsNs: null,
        detail: "Authenticated OHLCV transport is ready; provider ingest is not confirmed live." },
      consumerAckProtocolVersion: 1,
    });
    await this.refreshAuthAlarm();
  }

  acquireAckLease(subjectId, seriesKey, streamId) {
    const now = Date.now();
    const lease = this.one("SELECT lease_id AS leaseId, fencing_token AS fencingToken, expires_at_ms AS expiresAtMs FROM ohlcv_ack_leases WHERE subject_id=? AND series_key=?", subjectId, seriesKey);
    if (lease && lease.expiresAtMs > now) return null;
    if (!this.reserveDailyRows(3)) return null;
    const previous = this.one("SELECT fencing_token AS fencingToken FROM ohlcv_ack_fences WHERE subject_id=? AND series_key=?", subjectId, seriesKey);
    const fence = (previous?.fencingToken ?? 0) + 1;
    if (!Number.isSafeInteger(fence) || fence <= 0) throw new Error("OHLCV ACK fence exhausted");
    const leaseId = crypto.randomUUID();
    this.sql.exec("INSERT INTO ohlcv_ack_fences(subject_id,series_key,fencing_token) VALUES(?,?,?) ON CONFLICT(subject_id,series_key) DO UPDATE SET fencing_token=excluded.fencing_token", subjectId, seriesKey, fence);
    this.sql.exec("INSERT INTO ohlcv_ack_leases(subject_id,series_key,lease_id,fencing_token,expires_at_ms) VALUES(?,?,?,?,?) ON CONFLICT(subject_id,series_key) DO UPDATE SET lease_id=excluded.lease_id,fencing_token=excluded.fencing_token,expires_at_ms=excluded.expires_at_ms", subjectId, seriesKey, leaseId, fence, now + ACK_LEASE_MS);
    return { leaseId, fencingToken: fence, expiresAtMs: now + ACK_LEASE_MS };
  }

  renewAckLease(a) {
    const now = Date.now();
    const existing = this.one("SELECT expires_at_ms AS expiresAtMs FROM ohlcv_ack_leases WHERE subject_id=? AND series_key=? AND lease_id=? AND fencing_token=?", a.subjectId, a.seriesKey, a.ackLeaseId, a.fencingToken);
    if (!existing || existing.expiresAtMs <= now) return false;
    if (existing.expiresAtMs > now + ACK_LEASE_RENEW_WINDOW_MS) return true;
    if (!this.reserveDailyRows(2)) return false;
    const result = this.sql.exec(
      "UPDATE ohlcv_ack_leases SET expires_at_ms=? WHERE subject_id=? AND series_key=? AND lease_id=? AND fencing_token=? AND expires_at_ms>?",
      now + ACK_LEASE_MS, a.subjectId, a.seriesKey, a.ackLeaseId, a.fencingToken, now,
    );
    const changed = result.rowsWritten ?? result.changes ?? 0;
    return changed === 1;
  }

  async subscribe(socket, a, request) {
    if (a.subscribed) { safeClose(socket, 1008, "OHLCV series is already subscribed"); return; }
    if (request.version !== 1 || !request.series || request.canonicalInstrumentId !== a.identity.canonicalInstrumentId) {
      safeClose(socket, 4400, "Version 1 exact OHLCV subscription required"); return;
    }
    let resolved;
    let seriesKey;
    try {
      resolved = identityWithOptionalKey(request.series);
      if (canonicalJson(resolved.identity) !== canonicalJson(a.identity)) throw new TypeError("Ticket and subscription series differ");
      seriesKey = await sha256(canonicalJson(resolved.identity));
    } catch { safeClose(socket, 4403, "OHLCV ticket is bound to another series"); return; }
    const activeForSeries = this.activeSockets().filter(peer => {
      const peerState = peer.deserializeAttachment();
      return peerState?.subscribed === true && peerState.seriesKey === seriesKey;
    }).length;
    if (activeForSeries >= MAX_CONSUMERS_PER_SERIES) { safeClose(socket, 1013, "OHLCV free-tier per-series consumer cap reached"); return; }
    if (!(await this.serverEnabled()) || !(await this.isEntitled(a.subjectId, a.identity))) {
      safeClose(socket, 4403, "OHLCV entitlement or Server Master is unavailable"); return;
    }
    const streamId = crypto.randomUUID();
    let lease;
    try { lease = this.acquireAckLease(a.subjectId, seriesKey, streamId); }
    catch { safeClose(socket, 1013, "OHLCV ACK lease storage unavailable"); return; }
    if (!lease) { safeClose(socket, 1013, "Another OHLCV consumer owns the durable ACK lease"); return; }
    const next = { ...a, subscribed: true, seriesKey, series: makeSeries(a.identity, resolved.seriesKey), streamId,
      sequence: 0, ackLeaseId: lease.leaseId, fencingToken: lease.fencingToken, ackLeaseExpiresAtMs: lease.expiresAtMs };
    socket.serializeAttachment(next);
    // The socket was accepted once in fetch(); hibernation attachments carry its series identity.

    const high = this.one("SELECT COALESCE(MAX(cursor),0) AS highWater, COALESCE(MIN(cursor),0) AS minCursor FROM ohlcv_outbox");
    const highWater = Number(high?.highWater ?? 0);
    if (!Number.isSafeInteger(highWater) || highWater < 0) { safeClose(socket, 1013, "OHLCV global cursor exceeded the safe integer range"); return; }
    const requestedCursor = request.cursor === undefined ? null : (() => {
      try {
        const value = cursor(request.cursor);
        const numeric = Number(value);
        return Number.isSafeInteger(numeric) ? numeric : -1;
      } catch { return -1; }
    })();
    if (requestedCursor === -1) { safeClose(socket, 4400, "Invalid OHLCV replay cursor"); return; }
    if (requestedCursor !== null && requestedCursor > highWater) {
      safeSend(socket, { type: "market_data.ohlcv.resnapshot_required", version: 1, reason: "cursor_ahead_of_durable_high_water", snapshotCursor: String(highWater) });
      this.sendSnapshot(socket, next, highWater);
      await this.refreshAuthAlarm();
      return;
    }
    if (requestedCursor === null) {
      this.sendSnapshot(socket, next, highWater);
      await this.refreshAuthAlarm();
      return;
    }
    const floor = high?.minCursor ? Number(high.minCursor) - 1 : highWater;
    if (requestedCursor < floor) {
      safeSend(socket, { type: "market_data.ohlcv.resnapshot_required", version: 1, reason: "replay_cursor_expired", snapshotCursor: String(highWater) });
      this.sendSnapshot(socket, next, highWater);
      await this.refreshAuthAlarm();
      return;
    }
    const events = this.rows(
      "SELECT cursor,event_id AS eventId,series_json AS seriesJson,bar_json AS barJson FROM ohlcv_outbox WHERE cursor>? AND cursor<=? AND series_key=? ORDER BY cursor LIMIT ?",
      requestedCursor, highWater, seriesKey, MAX_REPLAY_EVENTS + 1,
    );
    if (events.length > MAX_REPLAY_EVENTS) {
      safeSend(socket, { type: "market_data.ohlcv.resnapshot_required", version: 1, reason: "replay_window_exceeded", snapshotCursor: String(highWater) });
      this.sendSnapshot(socket, next, highWater);
      await this.refreshAuthAlarm();
      return;
    }
    safeSend(socket, { type: "market_data.ohlcv.replay_started", version: 1, streamId, count: events.length,
      fromCursor: String(requestedCursor), throughCursor: String(highWater), fromSequence: 0, throughSequence: events.length });
    let sequence = 0;
    for (const event of events) {
      sequence += 1;
      if (!this.sendUpdate(socket, next, event, sequence)) return;
    }
    const afterReplay = { ...next, sequence };
    socket.serializeAttachment(afterReplay);
    safeSend(socket, { type: "market_data.ohlcv.replay_complete", version: 1, count: events.length,
      cursor: String(highWater), throughSequence: sequence });
    await this.refreshAuthAlarm();
  }

  sendSnapshot(socket, a, highWater) {
    const total = this.one("SELECT COUNT(*) AS count FROM ohlcv_bars WHERE series_key=?", a.seriesKey)?.count ?? 0;
    const rows = this.rows("SELECT payload FROM ohlcv_bars WHERE series_key=? ORDER BY CAST(ts_start_ns AS INTEGER) DESC LIMIT ?", a.seriesKey, MAX_SNAPSHOT_BARS);
    const bars = rows.reverse().map(row => JSON.parse(row.payload));
    safeSend(socket, {
      type: "market_data.ohlcv.snapshot", version: 1,
      state: bars.length ? "degraded" : "unavailable",
      feedState: bars.length ? "degraded" : "unavailable",
      timestampUnit: "nanoseconds", priceRepresentation: "decimal-string",
      count: bars.length, truncated: total > bars.length, bars, detail: bars.length ? "Persisted OHLCV bars are available; live provider freshness is not yet confirmed." : "No real OHLCV bars are available; provider ingest is not connected.",
      streamId: a.streamId, watermark: 0, cursor: String(highWater), generationId: a.streamId,
    });
  }

  async renewAuthentication(socket, a, payload) {
    if (!a.subscribed || payload.version !== undefined && payload.version !== 1 ||
        payload.canonicalInstrumentId !== a.identity.canonicalInstrumentId || !payload.series) {
      safeClose(socket, 4400, "Invalid OHLCV ticket renewal"); return;
    }
    let identity;
    try { identity = normalizeOhlcvSeriesIdentity({ ...payload.series, canonicalInstrumentId: payload.canonicalInstrumentId }); }
    catch { safeClose(socket, 4400, "Invalid OHLCV renewal identity"); return; }
    if (canonicalJson(identity) !== canonicalJson(a.identity)) { safeClose(socket, 4403, "Renewal identity differs from active series"); return; }
    let subject;
    try { subject = await this.consumeTicket(payload.ticket, identity, a.origin); }
    catch { safeClose(socket, 1013, "OHLCV ticket renewal unavailable"); return; }
    if (subject !== a.subjectId || !(await this.isEntitled(a.subjectId, identity)) || !(await this.serverEnabled())) {
      safeClose(socket, 4401, "OHLCV authentication renewal rejected"); return;
    }
    if (!this.renewAckLease(a)) { safeClose(socket, 1013, "OHLCV ACK lease lost during renewal"); return; }
    socket.serializeAttachment({ ...a, ackLeaseExpiresAtMs: Date.now() + ACK_LEASE_MS });
    safeSend(socket, { type: "market_data.auth.renewed", version: 1 });
  }

  sendUpdate(socket, a, row, sequence) {
    if (socket.readyState !== 1) return false;
    const eventId = row.eventId;
    const bar = typeof row.barJson === "string" ? JSON.parse(row.barJson) : row.bar;
    const series = typeof row.seriesJson === "string" ? JSON.parse(row.seriesJson) : a.series;
    const event = {
      type: "market_data.ohlcv.update", version: 1, streamId: a.streamId,
      eventId, cursor: String(row.cursor), generationId: a.streamId,
      sequence, emittedAtNs: nowNs(), operation: "upsert",
      isFinal: bar.completeness === "complete", series, bar,
    };
    event.digest = undefined;
    // The digest covers every field except digest itself, matching the frontend verifier.
    const digestInput = canonicalJson(event);
    // sendUpdate is synchronous after SHA-256 has been prepared by the caller.
    // A synchronous deterministic digest is used here to keep replay/live handoff atomic.
    const digest = eventDigestHex(digestInput);
    event.digest = digest;
    const pending = this.one("SELECT COUNT(*) AS count FROM ohlcv_ack_pending WHERE stream_id=?", a.streamId);
    if ((pending?.count ?? 0) >= MAX_PENDING_ACKS) {
      safeClose(socket, 1013, "OHLCV consumer is too slow; reconnect for a fresh snapshot"); return false;
    }
    if (!this.reserveDailyRows(2)) { safeClose(socket, 1013, "Zero-cost daily OHLCV quota guard reached"); return false; }
    try {
      if (!safeSend(socket, event)) return false;
      this.sql.exec("INSERT INTO ohlcv_ack_pending(stream_id,sequence,subject_id,series_key,cursor,event_id,event_digest) VALUES(?,?,?,?,?,?,?)",
        a.streamId, sequence, a.subjectId, a.seriesKey, Number(row.cursor), eventId, digest);
      socket.serializeAttachment({ ...a, sequence });
      return true;
    } catch { safeClose(socket, 1013, "OHLCV downstream send failed"); return false; }
  }

  async acknowledge(socket, a, message) {
    if (!a.subscribed || Object.keys(message).sort().join(",") !== "eventDigest,sequence,type,version" ||
        message.type !== "market_data.ack" || message.version !== 1 ||
        !Number.isSafeInteger(message.sequence) || message.sequence < 1 ||
        typeof message.eventDigest !== "string" || !/^[0-9a-f]{64}$/.test(message.eventDigest)) {
      safeClose(socket, 1008, "Invalid durable OHLCV ACK"); return;
    }
    const pending = this.one("SELECT cursor,event_id AS eventId,event_digest AS eventDigest FROM ohlcv_ack_pending WHERE stream_id=? AND sequence=? AND subject_id=? AND series_key=?",
      a.streamId, message.sequence, a.subjectId, a.seriesKey);
    const receipt = this.one("SELECT committed_cursor AS committedCursor,event_id AS eventId,event_digest AS eventDigest,stream_id AS streamId,sequence,receipt_version AS receiptVersion,fencing_token AS fencingToken FROM ohlcv_ack_receipts WHERE subject_id=? AND series_key=?",
      a.subjectId, a.seriesKey);
    if (!pending && receipt && receipt.streamId === a.streamId && receipt.sequence === message.sequence && receipt.eventDigest === message.eventDigest) {
      safeSend(socket, { type: "market_data.acknowledged", version: 1, accepted: true, duplicate: true,
        sequence: message.sequence, committedCursor: String(receipt.committedCursor), receiptVersion: receipt.receiptVersion });
      return;
    }
    if (!pending || pending.eventDigest !== message.eventDigest ||
        (receipt && (pending.cursor <= receipt.committedCursor || message.sequence <= receipt.sequence))) {
      safeSend(socket, { type: "market_data.ack_rejected", version: 1, reason: "invalid_or_stale_ack" });
      safeClose(socket, 1008, "Invalid durable OHLCV ACK"); return;
    }
    const now = Date.now();
    const lease = this.one("SELECT lease_id AS leaseId,fencing_token AS fencingToken,expires_at_ms AS expiresAtMs FROM ohlcv_ack_leases WHERE subject_id=? AND series_key=?",
      a.subjectId, a.seriesKey);
    if (!lease || lease.leaseId !== a.ackLeaseId || lease.fencingToken !== a.fencingToken || lease.expiresAtMs <= now ||
        !this.renewAckLease(a)) {
      safeClose(socket, 1013, "OHLCV ACK fencing lease lost"); return;
    }
    const renewedLease = this.one("SELECT expires_at_ms AS expiresAtMs FROM ohlcv_ack_leases WHERE subject_id=? AND series_key=? AND lease_id=? AND fencing_token=?",
      a.subjectId, a.seriesKey, a.ackLeaseId, a.fencingToken);
    if (!renewedLease) { safeClose(socket, 1013, "OHLCV ACK lease disappeared after renewal"); return; }
    socket.serializeAttachment(withAckLeaseExpiry(a, renewedLease));
    const pendingCount = this.one("SELECT COUNT(*) AS count FROM ohlcv_ack_pending WHERE stream_id=? AND sequence<=?", a.streamId, message.sequence)?.count ?? 0;
    if (!this.reserveDailyRows(2 + pendingCount)) { safeClose(socket, 1013, "Zero-cost daily OHLCV quota guard reached"); return; }
    const version = (receipt?.receiptVersion ?? 0) + 1;
    this.sql.exec(
      "INSERT INTO ohlcv_ack_receipts(subject_id,series_key,committed_cursor,event_id,event_digest,stream_id,sequence,receipt_version,fencing_token,updated_at_ms) VALUES(?,?,?,?,?,?,?,?,?,?) " +
      "ON CONFLICT(subject_id,series_key) DO UPDATE SET committed_cursor=excluded.committed_cursor,event_id=excluded.event_id,event_digest=excluded.event_digest,stream_id=excluded.stream_id,sequence=excluded.sequence,receipt_version=excluded.receipt_version,fencing_token=excluded.fencing_token,updated_at_ms=excluded.updated_at_ms",
      a.subjectId, a.seriesKey, pending.cursor, pending.eventId, pending.eventDigest, a.streamId, message.sequence, version, a.fencingToken, now,
    );
    this.sql.exec("DELETE FROM ohlcv_ack_pending WHERE stream_id=? AND sequence<=?", a.streamId, message.sequence);
    safeSend(socket, { type: "market_data.acknowledged", version: 1, accepted: true, duplicate: false,
      sequence: message.sequence, committedCursor: String(pending.cursor), receiptVersion: version });
    await this.refreshAuthAlarm();
  }


  async snapshot(request) {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    let identity;
    try { identity = normalizeOhlcvSeriesIdentity(body?.series); }
    catch { return json({ error: "invalid_series_identity" }, 400); }
    const seriesKey = await sha256(canonicalJson(identity));
    const requestedLimit = Number.isSafeInteger(body?.limit) && body.limit > 0 ? body.limit : MAX_SNAPSHOT_BARS;
    const limit = Math.min(requestedLimit, MAX_SNAPSHOT_BARS);
    const total = this.one("SELECT COUNT(*) AS count FROM ohlcv_bars WHERE series_key=?", seriesKey)?.count ?? 0;
    const rows = this.rows("SELECT payload FROM ohlcv_bars WHERE series_key=? ORDER BY CAST(ts_start_ns AS INTEGER) DESC LIMIT ?",
      seriesKey, limit);
    const bars = rows.reverse().map(row => JSON.parse(row.payload));
    const high = this.one("SELECT COALESCE(MAX(cursor),0) AS highWater FROM ohlcv_outbox");
    const lastIngest = this.one("SELECT int_value AS value FROM ohlcv_state WHERE state_key='last_ingest_at_ms'")?.value ?? 0;
    const fresh = lastIngest > 0 && Date.now() - lastIngest <= 30_000;
    const feedState = fresh ? "live" : bars.length ? "degraded" : "unavailable";
    return json({
      type: "market_data.ohlcv.snapshot", version: 1, state: bars.length ? (fresh ? "ready" : "degraded") : "unavailable",
      feedState, timestampUnit: "nanoseconds", priceRepresentation: "decimal-string",
      count: bars.length, truncated: total > bars.length, bars,
      detail: bars.length ? (fresh ? null : "Persisted real bars exist, but live provider freshness is not confirmed.") : "No real OHLCV bars are available; provider ingestion is not connected.",
      cursor: String(high?.highWater ?? 0),
    });
  }

  async ingest(request) {
    const lifecycleGeneration = this.lifecycleGeneration ?? 0;
    const shutdownError = () => json({ error: "ohlcv_server_disabled_during_ingest" }, 409);
    if (this.shutdownInProgress) return shutdownError();
    if (this.env.OHLCV_SOURCE_APPROVED !== "true" || this.env.OHLCV_PROVIDER_TERMS_VERIFIED !== "true" || !(await this.serverEnabled())) return json({ error: "ohlcv_source_terms_not_approved_or_disabled" }, 409);
    if (this.shutdownInProgress || lifecycleGeneration !== (this.lifecycleGeneration ?? 0)) return shutdownError();
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    let identity, bar;
    try {
      identity = normalizeOhlcvSeriesIdentity(body?.series);
      bar = validateOhlcvBarV1(body?.bar, identity);
      if (bar.origin !== "provider") throw new TypeError("Only provider-origin bars are accepted");
    } catch (error) { return json({ error: "invalid_ohlcv_event", detail: error instanceof Error ? error.message : "invalid" }, 400); }
    const seriesKey = await sha256(canonicalJson(identity));
    if (this.shutdownInProgress || lifecycleGeneration !== (this.lifecycleGeneration ?? 0)) return shutdownError();
    const now = Date.now();
    const cached = this.mappingCache.get(seriesKey);
    let authorized = cached && cached.expiresAtMs > now;
    if (!authorized) {
      authorized = await this.isIngestMappingActive(identity);
      if (this.shutdownInProgress || lifecycleGeneration !== (this.lifecycleGeneration ?? 0)) return shutdownError();
      this.mappingCache.set(seriesKey, { expiresAtMs: now + 60_000, authorized });
      if (this.mappingCache.size > 1_000) this.mappingCache.delete(this.mappingCache.keys().next().value);
    }
    if (!authorized) return json({ error: "provider_mapping_inactive" }, 403);
    // Re-read the authoritative server switch after every asynchronous mapping
    // lookup. The generation fence catches a concurrent internal stop; this
    // final D1 read also catches an OFF that changed the persisted control.
    if (this.shutdownInProgress || lifecycleGeneration !== (this.lifecycleGeneration ?? 0) ||
        !(await this.serverEnabled()) ||
        this.shutdownInProgress || lifecycleGeneration !== (this.lifecycleGeneration ?? 0)) return shutdownError();
    const barJson = canonicalJson(bar);
    const previous = this.one("SELECT payload FROM ohlcv_bars WHERE series_key=? AND ts_start_ns=?", seriesKey, bar.tsStartNs);
    if (previous?.payload === barJson) return json({ accepted: true, duplicate: true });
    if (previous) {
      let previousBar;
      try { previousBar = JSON.parse(previous.payload); }
      catch { return json({ error: "stored_ohlcv_bar_corrupt" }, 503); }
      if (isStaleOhlcvRevision(previousBar, bar)) return json({ error: "stale_ohlcv_revision" }, 409);
    }
    // Reserve one quota-ledger row plus six ingest mutation statements.
    // This is a steady-state estimate, not an account-wide meter: retention deletes can touch multiple rows.
    // Reserve only after duplicate/stale checks so rejected replays do not consume budget.
    if (!this.reserveDailyRows(7)) return json({ error: "zero_cost_daily_quota_reached" }, 429);
    const eventId = crypto.randomUUID();
    const seriesJson = canonicalJson(identity);
    this.sql.exec("INSERT INTO ohlcv_outbox(event_id,series_key,series_json,bar_json,created_at_ms) VALUES(?,?,?,?,?)",
      eventId, seriesKey, seriesJson, barJson, now);
    const inserted = this.one("SELECT last_insert_rowid() AS cursor");
    const durableCursor = Number(inserted.cursor);
    this.sql.exec("INSERT INTO ohlcv_bars(series_key,ts_start_ns,payload,updated_cursor) VALUES(?,?,?,?) " +
      "ON CONFLICT(series_key,ts_start_ns) DO UPDATE SET payload=excluded.payload,updated_cursor=excluded.updated_cursor",
      seriesKey, bar.tsStartNs, barJson, durableCursor);
    this.sql.exec("UPDATE ohlcv_state SET int_value=? WHERE state_key='last_ingest_at_ms'", now);
    this.sql.exec("DELETE FROM ohlcv_outbox WHERE cursor <= (SELECT MAX(cursor)-? FROM ohlcv_outbox)", MAX_OUTBOX_EVENTS);
    const min = this.one("SELECT COALESCE(MIN(cursor),0) AS minCursor FROM ohlcv_outbox");
    this.sql.exec("UPDATE ohlcv_state SET int_value=? WHERE state_key='retention_floor'", min.minCursor ? min.minCursor - 1 : durableCursor);
    this.sql.exec("DELETE FROM ohlcv_bars WHERE rowid IN (SELECT rowid FROM ohlcv_bars ORDER BY updated_cursor DESC LIMIT -1 OFFSET ?)", MAX_BAR_ROWS);
    const sockets = this.activeSockets().filter(socket => socket.readyState === 1);
    for (const socket of sockets) {
      const attachment = socket.deserializeAttachment();
      if (!attachment?.authorized || !attachment.subscribed || attachment.seriesKey !== seriesKey) continue;
      const nextSequence = attachment.sequence + 1;
      const row = { cursor: durableCursor, eventId, seriesJson: attachment.series ? canonicalJson(attachment.identity) : seriesJson, barJson };
      this.sendUpdate(socket, attachment, row, nextSequence);
    }
    return json({ accepted: true, cursor: String(durableCursor), eventId });
  }

  async isIngestMappingActive(identity) {
    if (!this.env?.DB) return false;
    const validAtNs = nowNs();
    const row = await this.env.DB.prepare(
      "SELECT canonical_id AS canonicalId FROM ohlcv_provider_mappings WHERE provider=? AND dataset=? AND publisher_id=? AND instrument_id=? " +
      "AND raw_symbol=? AND series_type=? AND canonical_id=? AND bucket_policy=? AND calendar_id=? AND calendar_version=? " +
      "AND valid_from_ns<=? AND (valid_to_ns IS NULL OR valid_to_ns>?) LIMIT 1",
    ).bind(identity.provider, identity.dataset, identity.publisherId, identity.instrumentId, identity.rawSymbol,
      identity.seriesType, identity.canonicalInstrumentId, identity.bucketPolicy, identity.calendarId,
      identity.calendarVersion, validAtNs, validAtNs).first();
    return row?.canonicalId === identity.canonicalInstrumentId;
  }

  async webSocketClose(socket) {
    const a = socket.deserializeAttachment();
    if (a?.subscribed && a.ackLeaseId) {
      this.sql.exec("DELETE FROM ohlcv_ack_leases WHERE subject_id=? AND series_key=? AND lease_id=? AND fencing_token=?",
        a.subjectId, a.seriesKey, a.ackLeaseId, a.fencingToken);
      this.sql.exec("DELETE FROM ohlcv_ack_pending WHERE stream_id=?", a.streamId);
    }
    await this.refreshAuthAlarm();
  }
  async webSocketError(socket) {
    safeClose(socket, 1011, "OHLCV WebSocket internal error");
    const a = socket.deserializeAttachment();
    if (a?.subscribed && a.ackLeaseId) {
      this.sql.exec("DELETE FROM ohlcv_ack_leases WHERE subject_id=? AND series_key=? AND lease_id=? AND fencing_token=?",
        a.subjectId, a.seriesKey, a.ackLeaseId, a.fencingToken);
      this.sql.exec("DELETE FROM ohlcv_ack_pending WHERE stream_id=?", a.streamId);
    }
    await this.refreshAuthAlarm();
  }
}

export function eventDigestHex(canonicalJsonValue) {
  // Small synchronous SHA-256 implementation avoids an await between durable cursor read and socket send.
  const bytes = new TextEncoder().encode(canonicalJsonValue);
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const bitLen = bytes.length * 8, total = Math.ceil((bytes.length + 9) / 64) * 64;
  const data = new Uint8Array(total); data.set(bytes); data[bytes.length] = 0x80;
  const view = new DataView(data.buffer); view.setUint32(total-8, Math.floor(bitLen / 0x100000000), false); view.setUint32(total-4, bitLen >>> 0, false);
  const w = new Uint32Array(64), rotr = (x,n) => (x>>>n)|(x<<(32-n));
  for(let off=0;off<total;off+=64){
    for(let i=0;i<16;i++)w[i]=view.getUint32(off+i*4,false);
    for(let i=16;i<64;i++){const x=w[i-15],y=w[i-2];w[i]=(w[i-16]+(rotr(x,7)^rotr(x,18)^(x>>>3))+w[i-7]+(rotr(y,17)^rotr(y,19)^(y>>>10)))>>>0;}
    let [a,b,c,d,e,f,g,h]=H;
    for(let i=0;i<64;i++){const t1=(h+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+K[i]+w[i])>>>0;const t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
    H[0]=(H[0]+a)>>>0;H[1]=(H[1]+b)>>>0;H[2]=(H[2]+c)>>>0;H[3]=(H[3]+d)>>>0;H[4]=(H[4]+e)>>>0;H[5]=(H[5]+f)>>>0;H[6]=(H[6]+g)>>>0;H[7]=(H[7]+h)>>>0;
  }
  return H.map(x=>x.toString(16).padStart(8,"0")).join("");
}
