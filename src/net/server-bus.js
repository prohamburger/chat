/**
 * One WebSocket to the room on the server (worker/index.js), with automatic
 * reconnect and catch-up: after (re)connecting we ask for every kept event
 * after our cursor, so nothing is missed while offline.
 */
import { SERVER_URL } from '../config.js';
import { clean, randId } from '../utils/text.js';
import { me } from '../core/identity.js';
import { deriveRoom, open, seal } from './room-crypto.js';

/** Identifies this page load, so we skip echoes of our own events. */
const SESSION = randId(12);

export function roomSocketUrl(topic, listen, base = SERVER_URL || location.origin) {
  const u = new URL('/api/room/' + topic, base);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  if (listen) u.searchParams.set('listen', '1');
  return u.href;
}

/**
 * @param {string} r room id   @param {string} k room key
 * @param {object} h callbacks: onWelcome(cid, peers), onJoin(cid), onLeave(cid), onStatus(connected),
 *                   onEvent(type, data, uid, {seq, from, replay}), onSynced(cursor)
 * @param {object} opt listen: receive kept events only and stay invisible;
 *                     after: cursor to sync from (number), or null for "from now on"
 */
export function createServerBus(r, k, h, { listen = false, after = 0 } = {}) {
  let closed = false, ws = null, synced = false, delay = 1000, pingTimer = null, pongTimer = null, retryTimer = null;
  let cursor = after;
  let chain = Promise.resolve(); // handle frames strictly in order
  const queue = []; // kept events / blobs written while offline
  const blobWaiters = new Map(); // id -> [resolve]
  const ctx = deriveRoom(r, k);

  const raw = (o) => ws?.readyState === 1 && ws.send(JSON.stringify(o));
  const bump = (seq) => { if (Number.isInteger(seq) && seq > (cursor ?? 0)) cursor = seq; };

  async function connect() {
    if (closed) return;
    const { topic } = await ctx;
    try { ws = new WebSocket(roomSocketUrl(topic, listen)); } catch { return retry(); }
    const sock = ws;
    sock.onopen = () => {
      delay = 1000;
      raw({ op: 'sync', after: cursor });
      // A dropped mobile connection often leaves the socket open but dead: no pong within 10 s → reconnect.
      pingTimer = setInterval(() => {
        if (sock.readyState !== 1) return;
        sock.send('ping');
        clearTimeout(pongTimer);
        pongTimer = setTimeout(() => drop(sock), 10000);
      }, 20000);
    };
    sock.onmessage = (ev) => { chain = chain.then(() => handle(ev.data)).catch((e) => console.warn('[server]', e)); };
    sock.onclose = () => drop(sock);
    sock.onerror = () => {};
  }
  /** Forget a socket (closed or presumed dead) and schedule a reconnect. */
  function drop(sock) {
    if (ws !== sock) return;
    clearInterval(pingTimer);
    clearTimeout(pongTimer);
    ws = null;
    sock.onclose = sock.onmessage = null;
    try { sock.close(); } catch {}
    if (synced) { synced = false; h.onStatus?.(false); }
    retry();
  }
  function retry(wait = delay) {
    if (closed) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, wait);
    delay = Math.min(delay * 2, 30000);
  }
  const onOffline = () => ws && drop(ws);
  const onOnline = () => { if (!ws) { delay = 1000; retry(200); } };
  addEventListener('offline', onOffline);
  addEventListener('online', onOnline);

  async function deliver(e, meta) {
    let p;
    try { p = await open((await ctx).key, e); } catch { return; } // not ours / tampered
    bump(meta.seq);
    if (!p || p.s === SESSION || typeof p.t !== 'string') return;
    h.onEvent?.(p.t, p.d, clean(p.u, 40), meta);
  }

  async function handle(data) {
    if (data === 'pong') return clearTimeout(pongTimer);
    let m;
    try { m = JSON.parse(data); } catch { return; }
    switch (m.op) {
      case 'welcome': return h.onWelcome?.(m.cid, m.peers || []);
      case 'joined': return h.onJoin?.(m.cid);
      case 'left': return h.onLeave?.(m.cid);
      case 'hist':
        for (const [seq, , e] of m.events || []) await deliver(e, { seq, from: null, replay: true });
        return;
      case 'synced':
        bump(m.last);
        if (cursor === null) cursor = m.last;
        synced = true;
        while (queue.length && ws?.readyState === 1) raw(queue.shift());
        h.onStatus?.(true);
        return h.onSynced?.(cursor);
      case 'ev': return deliver(m.e, { seq: m.seq, from: m.from, replay: false });
      case 'ack': return bump(m.seq);
      case 'blob': {
        const ws2 = blobWaiters.get(m.id) || [];
        blobWaiters.delete(m.id);
        let url = null;
        if (m.data) { try { url = await open((await ctx).key, m.data); } catch {} }
        for (const f of ws2) f(typeof url === 'string' ? url : null);
        return;
      }
      case 'slow': return console.warn('[server] rate limited');
    }
  }

  /** Kept frames survive disconnects; transient ones are dropped while offline. */
  function out(frame, keep) {
    if (synced && ws?.readyState === 1) raw(frame);
    else if (keep) queue.push(frame);
  }

  connect();

  return {
    /** Publish an event. keep: stored for history; to: one connection only. */
    async send(t, d, { keep = false, to } = {}) {
      if (closed || listen) return;
      const e = await seal((await ctx).key, { s: SESSION, u: me.uid, t, d });
      out({ op: 'pub', e, keep: keep ? 1 : 0, ...(to ? { to } : {}) }, keep);
    },
    async putBlob(id, dataUrl) {
      if (closed || listen || !dataUrl) return;
      out({ op: 'put', id, data: await seal((await ctx).key, dataUrl) }, true);
    },
    /** Resolves to the image data URL, or null if the server no longer has it. */
    getBlob(id) {
      return new Promise((resolve) => {
        const list = blobWaiters.get(id) || [];
        list.push(resolve);
        blobWaiters.set(id, list);
        if (list.length === 1) {
          if (synced) raw({ op: 'get', id });
          else queue.push({ op: 'get', id });
        }
        setTimeout(() => resolve(null), 20000);
      });
    },
    connected: () => synced,
    cursor: () => cursor,
    close() {
      closed = true;
      clearInterval(pingTimer);
      clearTimeout(pongTimer);
      clearTimeout(retryTimer);
      removeEventListener('offline', onOffline);
      removeEventListener('online', onOnline);
      try { ws?.close(1000); } catch {}
      ws = null;
    },
  };
}
