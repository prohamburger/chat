/**
 * Chat nhanh server: a Cloudflare Worker with one Durable Object per room.
 *
 * The server never sees plaintext. Clients derive from the invite link
 *   topic = SHA-256(room id + key)  → which room object to use
 *   key   = AES-GCM key             → stays in the browser
 * and send opaque encrypted strings. The room object fans them out to the
 * other sockets and keeps the ones marked `keep` (messages, reactions,
 * renames) plus encrypted image blobs, so late joiners get the history.
 *
 * WebSocket protocol (JSON text frames; "ping" → "pong" without waking the object):
 *   client → server
 *     {op:'sync', after: <seq>|null}   replay kept events after seq (null: none, just the cursor)
 *     {op:'pub', e, keep?, to?}        publish; `to` = one connection id
 *     {op:'put', id, data}             store an image blob
 *     {op:'get', id}                   fetch an image blob
 *   server → client
 *     {op:'welcome', cid, peers}       my connection id, the others online
 *     {op:'joined'|'left', cid}
 *     {op:'hist', events:[[seq, ts, e]...]}, then {op:'synced', last}
 *     {op:'ev', seq, ts, from, e}      seq only for kept events
 *     {op:'ack', seq} | {op:'put-ok', id} | {op:'blob', id, data|null} | {op:'slow'}
 */
import { DurableObject } from 'cloudflare:workers';

const ROOM_PATH = /^\/api\/room\/([0-9a-f]{64})$/;
const BLOB_ID = /^[a-z0-9]{6,40}$/;
const MAX_EVENT = 64 * 1024; // chars per published event
const MAX_BLOB = 400 * 1024; // chars per image blob
const KEEP_EVENTS = 2000; // per room
const KEEP_BLOB_BYTES = 40 * 1024 * 1024; // per room
const HIST_FRAME = 512 * 1024; // split history replies
const IDLE_MS = 30 * 24 * 3600 * 1000; // delete rooms idle for 30 days
const RATE = { burst: 40, perSec: 4 }; // per connection

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/api/health') return Response.json({ ok: true });
    const m = url.pathname.match(ROOM_PATH);
    if (!m) return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    if (!originAllowed(req, url, env)) return new Response('Forbidden', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
};

/** Same host, localhost, or listed in ALLOWED_ORIGINS (comma-separated). */
function originAllowed(req, url, env) {
  const origin = req.headers.get('Origin');
  if (!origin) return true; // non-browser clients
  let o;
  try { o = new URL(origin); } catch { return false; }
  if (o.host === url.host || o.hostname === 'localhost' || o.hostname === '127.0.0.1') return true;
  return (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(o.origin);
}

export class ChatRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS blobs (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL);
    `);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.buckets = new Map(); // cid -> {tokens, at}; lost on hibernation, which is fine
  }

  async fetch(req) {
    const listen = new URL(req.url).searchParams.get('listen') === '1';
    const { 0: client, 1: server } = new WebSocketPair();
    const cid = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ cid, listen });
    const peers = this.members().filter((x) => x.cid !== cid && !x.listen).map((x) => x.cid);
    server.send(JSON.stringify({ op: 'welcome', cid, peers }));
    if (!listen) this.broadcast({ op: 'joined', cid }, (x) => x.cid !== cid);
    await this.touch();
    return new Response(null, { status: 101, webSocket: client });
  }

  members() {
    return this.ctx.getWebSockets().map((ws) => ({ ws, ...(ws.deserializeAttachment() || {}) }));
  }

  broadcast(msg, filter) {
    const s = typeof msg === 'string' ? msg : JSON.stringify(msg);
    for (const x of this.members()) {
      if (!filter(x)) continue;
      try { x.ws.send(s); } catch {}
    }
  }

  allow(cid) {
    const now = Date.now();
    const b = this.buckets.get(cid) || { tokens: RATE.burst, at: now };
    b.tokens = Math.min(RATE.burst, b.tokens + ((now - b.at) / 1000) * RATE.perSec);
    b.at = now;
    this.buckets.set(cid, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  lastSeq() {
    return this.sql.exec('SELECT COALESCE(MAX(seq), 0) AS s FROM events').one().s;
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_BLOB + 1024) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const me = ws.deserializeAttachment() || {};
    const reply = (o) => { try { ws.send(JSON.stringify(o)); } catch {} };
    if (m.op !== 'sync' && !this.allow(me.cid)) return reply({ op: 'slow' });

    switch (m.op) {
      case 'sync': {
        const last = this.lastSeq();
        if (Number.isInteger(m.after) && m.after < last) {
          let frame = [], size = 0;
          for (const row of this.sql.exec('SELECT seq, ts, data FROM events WHERE seq > ? ORDER BY seq', m.after)) {
            frame.push([row.seq, row.ts, row.data]);
            size += row.data.length;
            if (size > HIST_FRAME) { reply({ op: 'hist', events: frame }); frame = []; size = 0; }
          }
          if (frame.length) reply({ op: 'hist', events: frame });
        }
        return reply({ op: 'synced', last });
      }
      case 'pub': {
        if (me.listen || typeof m.e !== 'string' || !m.e || m.e.length > MAX_EVENT) return;
        const ts = Date.now();
        let seq = null;
        if (m.keep) {
          seq = this.sql.exec('INSERT INTO events (ts, data) VALUES (?, ?) RETURNING seq', ts, m.e).one().seq;
          this.sql.exec('DELETE FROM events WHERE seq <= ?', seq - KEEP_EVENTS);
        }
        const out = JSON.stringify({ op: 'ev', seq, ts, from: me.cid, e: m.e });
        if (typeof m.to === 'string') this.broadcast(out, (x) => x.cid === m.to);
        else this.broadcast(out, (x) => x.cid !== me.cid && (seq !== null || !x.listen));
        if (seq !== null) { reply({ op: 'ack', seq }); await this.touch(); }
        return;
      }
      case 'put': {
        if (me.listen || !BLOB_ID.test(m.id) || typeof m.data !== 'string' || m.data.length > MAX_BLOB) return;
        this.sql.exec('INSERT OR REPLACE INTO blobs (id, ts, size, data) VALUES (?, ?, ?, ?)', m.id, Date.now(), m.data.length, m.data);
        let total = this.sql.exec('SELECT COALESCE(SUM(size), 0) AS t FROM blobs').one().t;
        while (total > KEEP_BLOB_BYTES) {
          this.sql.exec('DELETE FROM blobs WHERE id IN (SELECT id FROM blobs ORDER BY ts LIMIT 10)');
          total = this.sql.exec('SELECT COALESCE(SUM(size), 0) AS t FROM blobs').one().t;
        }
        reply({ op: 'put-ok', id: m.id });
        await this.touch();
        return;
      }
      case 'get': {
        if (!BLOB_ID.test(m.id)) return;
        const row = this.sql.exec('SELECT data FROM blobs WHERE id = ?', m.id).toArray()[0];
        return reply({ op: 'blob', id: m.id, data: row ? row.data : null });
      }
    }
  }

  async webSocketClose(ws, code) {
    const me = ws.deserializeAttachment() || {};
    this.buckets.delete(me.cid);
    if (!me.listen) this.broadcast({ op: 'left', cid: me.cid }, (x) => x.cid !== me.cid);
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch {}
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws, 1011);
  }

  /** Push the idle-deletion alarm forward (at most once an hour). */
  async touch() {
    const now = Date.now();
    const at = await this.ctx.storage.getAlarm();
    if (!at || at - now < IDLE_MS - 3600_000) await this.ctx.storage.setAlarm(now + IDLE_MS);
  }

  async alarm() {
    if (this.ctx.getWebSockets().length) return this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
    await this.ctx.storage.deleteAll(); // idle for 30 days: forget the room
  }
}
