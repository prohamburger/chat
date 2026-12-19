/**
 * ChatRoom: one Durable Object per room, with its own SQLite database.
 *
 * Tables
 *   events   kept events (messages, reactions, edits, recalls, renames), numbered by seq
 *   blobs    small encrypted images (sent over the socket)
 *   files    encrypted files and voice clips (uploaded over HTTP), split into 1 MB chunks
 *   kv       latest value per key, e.g. "seen:<uid>" read receipts
 *   push     Web Push subscriptions of devices that use this room
 *   meta     the room topic (needed in push payloads)
 *
 * WebSocket protocol (JSON text frames; "ping" → "pong" without waking the object):
 *   client → server
 *     {op:'hi', device, visible}            who/where I am (push targeting)
 *     {op:'sync', after, tail?}             kept events after seq `after` (null: none, from now on);
 *                                           with after=0 and tail=N only the newest N
 *     {op:'older', before, limit}           kept events before seq `before`, newest `limit` of them
 *     {op:'pub', e, keep?, to?, ref?, own?, notify?}
 *                                           publish; `own` = SHA-256 of the owner's secret (allows redact),
 *                                           `notify` = send push notifications for it
 *     {op:'redact', secret, seq?, blobs?}   delete my own event / blobs (sha256(secret) must match `own`)
 *     {op:'set', key, e}                    store a kv value and broadcast it
 *     {op:'mset', ver, e, ref}              replace the music queue state if `ver` is the current version
 *     {op:'put', id, data, own?} / {op:'get', id}       small image blobs
 *     {op:'push-sub', device, sub} / {op:'push-unsub', device}
 *   server → client
 *     {op:'welcome', cid, peers} {op:'joined'|'left', cid}
 *     {op:'hist', events:[[seq, ts, e]...]} {op:'kv', items:[[key, ts, e]...]} {op:'mstate', ver, ts, e},
 *       then {op:'synced', last, first, now}   (now: server clock, to line up shared playback)
 *     {op:'mstate', ver, ts, e} {op:'mres', ref, ok}   music queue changed / result of my mset
 *     {op:'older', events, first}
 *     {op:'ev', seq, ts, from, e}           seq only for kept events
 *     {op:'kvset', key, ts, e}
 *     {op:'ack', seq, ref} {op:'put-ok', id} {op:'blob', id, data|null} {op:'slow', ref?}
 */
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './index';
import { isPushSubscription, sendPush, type PushSubscriptionJson } from './push';

const BLOB_ID = /^[a-z0-9]{6,40}$/;
const DEVICE_ID = /^[a-z0-9]{8,40}$/;
const KV_KEY = /^[a-z]{1,10}:[a-z0-9]{1,40}$/;
const OWN = /^[0-9a-f]{64}$/;
const MAX_EVENT = 64 * 1024; // chars per published event
const MAX_BLOB = 400 * 1024; // chars per image blob
const MAX_KV = 4 * 1024;
const MAX_MUSIC = 32 * 1024; // encrypted music queue state
const KEEP_EVENTS = 10_000; // per room
const KEEP_KV = 500;
const KEEP_BLOB_BYTES = 40 * 1024 * 1024; // images, per room
const KEEP_FILE_BYTES = 200 * 1024 * 1024; // files and voice, per room
const MAX_FILE = 26 * 1024 * 1024; // one encrypted file (25 MB + overhead)
const CHUNK = 1024 * 1024;
const HIST_FRAME = 512 * 1024; // split history replies
const IDLE_MS = 30 * 24 * 3600 * 1000; // delete rooms idle for 30 days
const RATE = { burst: 60, perSec: 5 }; // per connection
const PUSH_GAP_MS = 10_000; // at most one push per device and room every 10 s

interface Attachment { cid: string; listen: boolean; device?: string; visible?: boolean }
type Row = Record<string, SqlStorageValue>;

const sha256hex = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');

export class ChatRoom extends DurableObject<Env> {
  sql: SqlStorage;
  buckets = new Map<string, { tokens: number; at: number }>(); // lost on hibernation, which is fine
  lastPush = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS blobs (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, size INTEGER NOT NULL, owner TEXT);
      CREATE TABLE IF NOT EXISTS file_chunks (id TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, n));
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, ts INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS push (device TEXT PRIMARY KEY, sub TEXT NOT NULL, ts INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS music (id INTEGER PRIMARY KEY CHECK (id = 1), ver INTEGER NOT NULL, ts INTEGER NOT NULL, data TEXT NOT NULL);
    `);
    // Rooms created by the first server version lack the owner columns.
    for (const t of ['events', 'blobs']) {
      const has = this.sql.exec(`SELECT COUNT(*) AS c FROM pragma_table_info('${t}') WHERE name = 'owner'`).one().c;
      if (!has) this.sql.exec(`ALTER TABLE ${t} ADD COLUMN owner TEXT`);
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /* ---------------- HTTP: socket upgrade and file transfer ---------------- */

  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const topic = url.searchParams.get('topic') || '';
    this.rememberTopic(topic);
    const file = url.pathname.match(/\/file\/([a-z0-9]{6,40})$/);
    if (file) return this.fileRequest(req, file[1], url.searchParams.get('own'));

    const listen = url.searchParams.get('listen') === '1';
    const { 0: client, 1: server } = new WebSocketPair();
    const cid = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ cid, listen } satisfies Attachment);
    const peers = this.members().filter((x) => x.cid !== cid && !x.listen).map((x) => x.cid);
    server.send(JSON.stringify({ op: 'welcome', cid, peers }));
    if (!listen) this.broadcast({ op: 'joined', cid }, (x) => x.cid !== cid);
    await this.touch();
    return new Response(null, { status: 101, webSocket: client });
  }

  rememberTopic(topic: string) {
    if (!/^[0-9a-f]{64}$/.test(topic)) return;
    this.sql.exec('INSERT OR IGNORE INTO meta (k, v) VALUES (?, ?)', 'topic', topic);
  }

  async fileRequest(req: Request, id: string, own: string | null): Promise<Response> {
    if (req.method === 'GET') {
      const meta = this.sql.exec('SELECT size FROM files WHERE id = ?', id).toArray()[0];
      if (!meta) return new Response('Not found', { status: 404 });
      const parts = this.sql.exec('SELECT data FROM file_chunks WHERE id = ? ORDER BY n', id).toArray();
      const body = new Uint8Array(Number(meta.size));
      let o = 0;
      for (const p of parts) { const u = new Uint8Array(p.data as ArrayBuffer); body.set(u, o); o += u.length; }
      return new Response(body, {
        headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' },
      });
    }
    if (req.method === 'PUT') {
      const len = Number(req.headers.get('Content-Length') || 0);
      if (len > MAX_FILE) return new Response('Too large', { status: 413 });
      const data = new Uint8Array(await req.arrayBuffer());
      if (!data.length || data.length > MAX_FILE) return new Response('Bad size', { status: 413 });
      if (this.sql.exec('SELECT 1 FROM files WHERE id = ?', id).toArray().length) return new Response('Exists', { status: 409 });
      this.sql.exec('INSERT INTO files (id, ts, size, owner) VALUES (?, ?, ?, ?)', id, Date.now(), data.length, own && OWN.test(own) ? own : null);
      for (let n = 0, o = 0; o < data.length; n++, o += CHUNK) {
        this.sql.exec('INSERT INTO file_chunks (id, n, data) VALUES (?, ?, ?)', id, n, data.subarray(o, o + CHUNK));
      }
      this.trimFiles();
      await this.touch();
      return new Response(null, { status: 201 });
    }
    return new Response('Method not allowed', { status: 405 });
  }

  trimFiles() {
    let total = Number(this.sql.exec('SELECT COALESCE(SUM(size), 0) AS t FROM files').one().t);
    while (total > KEEP_FILE_BYTES) {
      const old = this.sql.exec('SELECT id, size FROM files ORDER BY ts LIMIT 1').one();
      this.deleteFile(String(old.id));
      total -= Number(old.size);
    }
  }
  deleteFile(id: string) {
    this.sql.exec('DELETE FROM file_chunks WHERE id = ?', id);
    this.sql.exec('DELETE FROM files WHERE id = ?', id);
  }

  /* ---------------- WebSocket ---------------- */

  members() {
    return this.ctx.getWebSockets().map((ws) => ({ ws, ...((ws.deserializeAttachment() || {}) as Attachment) }));
  }

  broadcast(msg: object | string, filter: (x: Attachment) => boolean) {
    const s = typeof msg === 'string' ? msg : JSON.stringify(msg);
    for (const x of this.members()) {
      if (!filter(x)) continue;
      try { x.ws.send(s); } catch {}
    }
  }

  allow(cid: string): boolean {
    const now = Date.now();
    const b = this.buckets.get(cid) || { tokens: RATE.burst, at: now };
    b.tokens = Math.min(RATE.burst, b.tokens + ((now - b.at) / 1000) * RATE.perSec);
    b.at = now;
    this.buckets.set(cid, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  sendEvents(reply: (o: object) => void, op: 'hist' | 'older', rows: Row[], extra: object = {}) {
    let frame: unknown[] = [], size = 0;
    const flush = (last: boolean) => {
      if (frame.length || last) reply({ op, events: frame, ...(last ? extra : {}) });
      frame = []; size = 0;
    };
    for (const row of rows) {
      frame.push([row.seq, row.ts, row.data]);
      size += String(row.data).length;
      if (size > HIST_FRAME) flush(false);
    }
    flush(op === 'older');
  }

  music(): { ver: number; ts: number; e: string } | null {
    const row = this.sql.exec('SELECT ver, ts, data FROM music WHERE id = 1').toArray()[0];
    return row ? { ver: Number(row.ver), ts: Number(row.ts), e: String(row.data) } : null;
  }

  firstSeq(): number { return Number(this.sql.exec('SELECT COALESCE(MIN(seq), 0) AS s FROM events').one().s); }
  lastSeq(): number { return Number(this.sql.exec('SELECT COALESCE(MAX(seq), 0) AS s FROM events').one().s); }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > MAX_BLOB + 1024) return;
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw); } catch { return; }
    const me = (ws.deserializeAttachment() || {}) as Attachment;
    const reply = (o: object) => { try { ws.send(JSON.stringify(o)); } catch {} };
    if (m.op !== 'sync' && m.op !== 'hi' && !this.allow(me.cid)) return reply({ op: 'slow', ref: typeof m.ref === 'string' ? m.ref.slice(0, 20) : undefined });

    switch (m.op) {
      case 'hi': {
        if (typeof m.device === 'string' && DEVICE_ID.test(m.device)) me.device = m.device;
        me.visible = !!m.visible;
        ws.serializeAttachment(me);
        return;
      }
      case 'sync': {
        const last = this.lastSeq(), first = this.firstSeq();
        const after = m.after;
        if (Number.isInteger(after) && (after as number) < last) {
          const tail = Number(m.tail);
          const rows = after === 0 && Number.isInteger(tail) && tail > 0
            ? this.sql.exec('SELECT * FROM (SELECT seq, ts, data FROM events ORDER BY seq DESC LIMIT ?) ORDER BY seq', Math.min(tail, 1000)).toArray()
            : this.sql.exec('SELECT seq, ts, data FROM events WHERE seq > ? ORDER BY seq', after).toArray();
          this.sendEvents(reply, 'hist', rows);
        }
        if (!me.listen) {
          const items = this.sql.exec('SELECT key, ts, data FROM kv ORDER BY ts').toArray().map((r) => [r.key, r.ts, r.data]);
          if (items.length) reply({ op: 'kv', items });
        }
        const music = this.music(); // listeners too: the room list shows which rooms play music
        if (music) reply({ op: 'mstate', ...music });
        return reply({ op: 'synced', last, first, now: Date.now() });
      }
      case 'older': {
        const before = Number(m.before), limit = Math.min(Math.max(Number(m.limit) || 100, 1), 500);
        if (!Number.isInteger(before)) return;
        const rows = this.sql.exec('SELECT * FROM (SELECT seq, ts, data FROM events WHERE seq < ? ORDER BY seq DESC LIMIT ?) ORDER BY seq', before, limit).toArray();
        return this.sendEvents(reply, 'older', rows, { first: this.firstSeq() });
      }
      case 'pub': {
        const e = m.e;
        if (me.listen || typeof e !== 'string' || !e || e.length > MAX_EVENT) return;
        const ts = Date.now();
        let seq: number | null = null;
        if (m.keep) {
          const own = typeof m.own === 'string' && OWN.test(m.own) ? m.own : null;
          seq = Number(this.sql.exec('INSERT INTO events (ts, data, owner) VALUES (?, ?, ?) RETURNING seq', ts, e, own).one().seq);
          this.sql.exec('DELETE FROM events WHERE seq <= ?', seq - KEEP_EVENTS);
        }
        const out = JSON.stringify({ op: 'ev', seq, ts, from: me.cid, e });
        if (typeof m.to === 'string') this.broadcast(out, (x) => x.cid === m.to);
        else this.broadcast(out, (x) => x.cid !== me.cid && (seq !== null || !x.listen));
        if (seq !== null) {
          reply({ op: 'ack', seq, ref: typeof m.ref === 'string' ? m.ref.slice(0, 40) : undefined });
          if (m.notify) this.ctx.waitUntil(this.notify(me, e));
          await this.touch();
        }
        return;
      }
      case 'redact': {
        if (typeof m.secret !== 'string' || m.secret.length > 200) return;
        const own = await sha256hex(m.secret);
        if (Number.isInteger(m.seq)) this.sql.exec('DELETE FROM events WHERE seq = ? AND owner = ?', m.seq, own);
        if (Array.isArray(m.blobs)) {
          for (const id of m.blobs.slice(0, 20)) {
            if (typeof id !== 'string' || !BLOB_ID.test(id)) continue;
            this.sql.exec('DELETE FROM blobs WHERE id = ? AND owner = ?', id, own);
            if (this.sql.exec('SELECT 1 FROM files WHERE id = ? AND owner = ?', id, own).toArray().length) this.deleteFile(id);
          }
        }
        return;
      }
      case 'set': {
        if (me.listen || typeof m.key !== 'string' || !KV_KEY.test(m.key) || typeof m.e !== 'string' || m.e.length > MAX_KV) return;
        const ts = Date.now();
        this.sql.exec('INSERT OR REPLACE INTO kv (key, ts, data) VALUES (?, ?, ?)', m.key, ts, m.e);
        this.sql.exec('DELETE FROM kv WHERE key NOT IN (SELECT key FROM kv ORDER BY ts DESC LIMIT ?)', KEEP_KV);
        this.broadcast({ op: 'kvset', key: m.key, ts, e: m.e }, (x) => x.cid !== me.cid && !x.listen);
        return;
      }
      case 'mset': {
        // Shared music queue: one encrypted state, replaced only if the writer saw the latest version.
        // Listeners may write too: someone playing this room's music while chatting elsewhere moves it on.
        if (typeof m.e !== 'string' || m.e.length > MAX_MUSIC || !Number.isInteger(m.ver)) return;
        const ref = typeof m.ref === 'string' ? m.ref.slice(0, 20) : undefined;
        const cur = this.music();
        if ((cur?.ver || 0) !== m.ver) {
          if (cur) reply({ op: 'mstate', ...cur });
          return reply({ op: 'mres', ref, ok: false });
        }
        const next = { ver: (m.ver as number) + 1, ts: Date.now(), e: m.e };
        this.sql.exec('INSERT OR REPLACE INTO music (id, ver, ts, data) VALUES (1, ?, ?, ?)', next.ver, next.ts, next.e);
        this.broadcast({ op: 'mstate', ...next }, () => true); // listeners too (room list's music notes)
        reply({ op: 'mres', ref, ok: true });
        await this.touch();
        return;
      }
      case 'put': {
        const id = m.id, data = m.data;
        if (me.listen || typeof id !== 'string' || !BLOB_ID.test(id) || typeof data !== 'string' || data.length > MAX_BLOB) return;
        const own = typeof m.own === 'string' && OWN.test(m.own) ? m.own : null;
        this.sql.exec('INSERT OR REPLACE INTO blobs (id, ts, size, data, owner) VALUES (?, ?, ?, ?, ?)', id, Date.now(), data.length, data, own);
        let total = Number(this.sql.exec('SELECT COALESCE(SUM(size), 0) AS t FROM blobs').one().t);
        while (total > KEEP_BLOB_BYTES) {
          this.sql.exec('DELETE FROM blobs WHERE id IN (SELECT id FROM blobs ORDER BY ts LIMIT 10)');
          total = Number(this.sql.exec('SELECT COALESCE(SUM(size), 0) AS t FROM blobs').one().t);
        }
        reply({ op: 'put-ok', id });
        await this.touch();
        return;
      }
      case 'get': {
        if (typeof m.id !== 'string' || !BLOB_ID.test(m.id)) return;
        const row = this.sql.exec('SELECT data FROM blobs WHERE id = ?', m.id).toArray()[0];
        return reply({ op: 'blob', id: m.id, data: row ? row.data : null });
      }
      case 'push-sub': {
        if (typeof m.device !== 'string' || !DEVICE_ID.test(m.device) || !isPushSubscription(m.sub)) return;
        const sub = m.sub as PushSubscriptionJson;
        const clean = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
        this.sql.exec('INSERT OR REPLACE INTO push (device, sub, ts) VALUES (?, ?, ?)', m.device, JSON.stringify(clean), Date.now());
        this.sql.exec('DELETE FROM push WHERE device NOT IN (SELECT device FROM push ORDER BY ts DESC LIMIT 200)');
        return;
      }
      case 'push-unsub': {
        if (typeof m.device === 'string') this.sql.exec('DELETE FROM push WHERE device = ?', m.device);
        return;
      }
    }
  }

  /** Push a new message to subscribed devices that are not looking at this room right now. */
  async notify(from: Attachment, e: string) {
    const vapid = this.env.VAPID_PUBLIC_KEY && this.env.VAPID_PRIVATE_KEY
      ? { publicKey: this.env.VAPID_PUBLIC_KEY, privateKey: this.env.VAPID_PRIVATE_KEY, subject: this.env.VAPID_SUBJECT || 'https://example.invalid' }
      : null;
    if (!vapid) return;
    const topic = String(this.sql.exec("SELECT v FROM meta WHERE k = 'topic'").toArray()[0]?.v || '');
    if (!topic) return;
    const watching = new Set(this.members().filter((x) => !x.listen && x.visible && x.device).map((x) => x.device));
    const now = Date.now();
    // The encrypted event rides along when it fits (push payloads are limited to ~4 KB);
    // the service worker decrypts it with the room key to show the message.
    const payload = { t: topic, e: e.length <= 3000 ? e : undefined };
    const subs = this.sql.exec('SELECT device, sub FROM push').toArray();
    let skipped = 0;
    await Promise.all(subs.map(async (r) => {
      const device = String(r.device);
      if (device === from.device || watching.has(device) || now - (this.lastPush.get(device) || 0) < PUSH_GAP_MS) { skipped++; return; }
      this.lastPush.set(device, now);
      try {
        const status = await sendPush(JSON.parse(String(r.sub)), payload, vapid, { topic: topic.slice(0, 32) });
        if (status === 404 || status === 410) this.sql.exec('DELETE FROM push WHERE device = ?', device);
        else if (status >= 400) console.warn('push failed', status);
        else console.log('push sent', status);
      } catch (err) { console.warn('push error', err); }
    }));
    if (skipped) console.log('push skipped', skipped, 'of', subs.length);
  }

  override async webSocketClose(ws: WebSocket, code: number) {
    const me = (ws.deserializeAttachment() || {}) as Attachment;
    this.buckets.delete(me.cid);
    if (!me.listen) this.broadcast({ op: 'left', cid: me.cid }, (x) => x.cid !== me.cid);
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch {}
  }

  override async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws, 1011);
  }

  /** Push the idle-deletion alarm forward (at most once an hour). */
  async touch() {
    const now = Date.now();
    const at = await this.ctx.storage.getAlarm();
    if (!at || at - now < IDLE_MS - 3600_000) await this.ctx.storage.setAlarm(now + IDLE_MS);
  }

  override async alarm() {
    if (this.ctx.getWebSockets().length) return this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
    await this.ctx.storage.deleteAll(); // idle for 30 days: forget the room
  }
}
