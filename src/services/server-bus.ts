/**
 * One WebSocket to a room on the server (worker/room.ts), with automatic
 * reconnect and catch-up: after (re)connecting we ask for every kept event
 * after our cursor, so nothing is missed while offline. Everything that
 * leaves the browser is sealed with the room key first.
 */
import { SERVER_URL } from '@/config';
import { clean, randId } from '@/lib/text';
import { deriveRoom, open, seal, type RoomKeys } from '@/lib/room-crypto';
import type { EventType } from '@/types';
import { identity } from './identity';

/** Identifies this page load, so we skip echoes of our own events. */
const SESSION = randId(12);

export interface EventMeta { seq: number | null; from: string | null; replay: boolean; ts: number }

export interface BusHandlers {
  onWelcome?(cid: string): void;
  onJoin?(cid: string): void;
  onLeave?(cid: string): void;
  onStatus?(connected: boolean): void;
  onEvent?(type: EventType, data: unknown, uid: string, meta: EventMeta): void;
  /** History replay finished. `first` is the oldest seq the server still has. */
  onSynced?(cursor: number | null, first: number): void;
  onKv?(key: string, value: unknown): void;
  /** The room's shared music state changed (or arrived on joining). */
  onMusic?(value: unknown, ver: number): void;
}

export interface BusOptions {
  /** Receive kept events only and stay invisible to the room. */
  listen?: boolean;
  /** Cursor to sync from; 0 = the newest `tail` events; null = from now on. */
  after?: number | null;
  tail?: number;
}

export type ServerBus = ReturnType<typeof createServerBus>;

export function roomSocketUrl(topic: string, listen: boolean, base = SERVER_URL || location.origin): string {
  const u = new URL('/api/room/' + topic, base);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  if (listen) u.searchParams.set('listen', '1');
  return u.href;
}

export function createServerBus(r: string, k: string, h: BusHandlers, opts: BusOptions = {}) {
  const listen = !!opts.listen;
  let closed = false, synced = false, delay = 1000;
  let ws: WebSocket | null = null;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let pongTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let cursor: number | null = opts.after === undefined ? 0 : opts.after;
  let first = 0;
  let chain = Promise.resolve(); // handle frames strictly in order
  const queue: object[] = []; // kept events / blobs written while offline
  const blobWaiters = new Map<string, ((v: string | null) => void)[]>();
  const acks = new Map<string, (seq: number) => void>();
  const musicAcks = new Map<string, (ok: boolean) => void>();
  let musicVer = 0;
  let clockSkew = 0; // server clock − ours, from the last sync
  const pending = new Map<string, object>(); // kept events sent but not acknowledged yet
  let olderWaiter: ((r: { count: number; first: number }) => void) | null = null;
  let pushSub: PushSubscriptionJSON | null = null;
  let visible = !document.hidden;
  const keys: Promise<RoomKeys> = deriveRoom(r, k);

  const raw = (o: object) => { if (ws?.readyState === 1) ws.send(JSON.stringify(o)); };
  const bump = (seq: number | null) => { if (Number.isInteger(seq) && (seq as number) > (cursor ?? 0)) cursor = seq; };

  async function connect() {
    if (closed) return;
    const { topic } = await keys;
    let sock: WebSocket;
    try { sock = new WebSocket(roomSocketUrl(topic, listen)); } catch { return retry(); }
    ws = sock;
    sock.onopen = () => {
      delay = 1000;
      raw({ op: 'hi', device: identity.device, visible });
      raw({ op: 'sync', after: cursor, tail: cursor === 0 ? opts.tail : undefined });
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
  function drop(sock: WebSocket) {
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
  const onOffline = () => { if (ws) drop(ws); };
  const onOnline = () => { if (!ws) { delay = 1000; retry(200); } };
  const onVisibility = () => { visible = !document.hidden; raw({ op: 'hi', device: identity.device, visible }); };
  addEventListener('offline', onOffline);
  addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);

  async function decrypt<T>(e: string): Promise<T | null> {
    try { return await open<T>((await keys).key, e); } catch { return null; } // not ours / tampered
  }

  interface Envelope { s: string; u: string; t: EventType; d: unknown }
  async function deliver(e: string, meta: EventMeta) {
    const p = await decrypt<Envelope>(e);
    if (!meta.replay || meta.seq !== null) bump(meta.seq);
    if (!p || p.s === SESSION || typeof p.t !== 'string') return;
    h.onEvent?.(p.t, p.d, clean(p.u, 40), meta);
  }

  async function handle(data: string) {
    if (data === 'pong') return clearTimeout(pongTimer);
    let m: Record<string, unknown>;
    try { m = JSON.parse(data); } catch { return; }
    switch (m.op) {
      case 'welcome': return h.onWelcome?.(m.cid as string);
      case 'joined': return h.onJoin?.(m.cid as string);
      case 'left': return h.onLeave?.(m.cid as string);
      case 'hist':
        for (const [seq, ts, e] of (m.events as [number, number, string][]) || []) await deliver(e, { seq, ts, from: null, replay: true });
        return;
      case 'older': {
        const events = (m.events as [number, number, string][]) || [];
        for (const [seq, ts, e] of events) {
          const p = await decrypt<Envelope>(e);
          if (p && typeof p.t === 'string') h.onEvent?.(p.t, p.d, clean(p.u, 40), { seq, ts, from: null, replay: true });
        }
        first = Number(m.first) || 0;
        olderWaiter?.({ count: events.length, first });
        olderWaiter = null;
        return;
      }
      case 'kv':
        for (const [key, , e] of (m.items as [string, number, string][]) || []) {
          const v = await decrypt(e);
          if (v) h.onKv?.(key, v);
        }
        return;
      case 'kvset': {
        const v = await decrypt(m.e as string);
        if (v) h.onKv?.(m.key as string, v);
        return;
      }
      case 'mstate': {
        const ver = Number(m.ver) || 0;
        if (ver < musicVer) return;
        musicVer = ver;
        const v = await decrypt(m.e as string);
        return h.onMusic?.(v, ver);
      }
      case 'mres': {
        const f = musicAcks.get(m.ref as string);
        if (f) { musicAcks.delete(m.ref as string); f(!!m.ok); }
        return;
      }
      case 'synced':
        if (Number.isFinite(m.now)) clockSkew = (m.now as number) - Date.now();
        bump(m.last as number);
        if (cursor === null) cursor = m.last as number;
        first = Number(m.first) || 0;
        synced = true;
        // Sent on a socket that died before the server confirmed: send again (receivers ignore duplicates).
        for (const f of pending.values()) if (!queue.includes(f)) raw(f);
        while (queue.length && ws?.readyState === 1) raw(queue.shift()!);
        if (pushSub) raw({ op: 'push-sub', device: identity.device, sub: pushSub });
        h.onStatus?.(true);
        return h.onSynced?.(cursor, first);
      case 'ev': return deliver(m.e as string, { seq: m.seq as number | null, ts: m.ts as number, from: m.from as string, replay: false });
      case 'ack': {
        bump(m.seq as number);
        pending.delete(m.ref as string);
        const f = acks.get(m.ref as string);
        if (f) { acks.delete(m.ref as string); f(m.seq as number); }
        return;
      }
      case 'blob': {
        const waiters = blobWaiters.get(m.id as string) || [];
        blobWaiters.delete(m.id as string);
        const url = m.data ? await decrypt<string>(m.data as string) : null;
        for (const f of waiters) f(typeof url === 'string' ? url : null);
        return;
      }
      case 'slow': {
        // Too fast: the server dropped this frame. Kept events are sent again a bit later.
        const f = typeof m.ref === 'string' ? pending.get(m.ref) : undefined;
        if (f) setTimeout(() => { if (pending.has(m.ref as string)) out(f, true); }, 1500);
        return console.warn('[server] rate limited');
      }
    }
  }

  /** Kept frames survive disconnects; transient ones are dropped while offline. */
  function out(frame: object, keep: boolean) {
    if (synced && ws?.readyState === 1) raw(frame);
    else if (keep) queue.push(frame);
  }

  connect();

  return {
    /**
     * Publish an event. keep: stored for history (resolves to its seq once stored);
     * to: one connection only; own: ownership hash (allows a later recall); notify: push.
     */
    async send(t: EventType, d: unknown, o: { keep?: boolean; to?: string; own?: string; notify?: boolean } = {}): Promise<number | null> {
      if (closed || listen) return null;
      const e = await seal((await keys).key, { s: SESSION, u: identity.uid, t, d });
      const ref = o.keep ? randId(8) : undefined;
      const seq = ref ? new Promise<number>((res) => acks.set(ref, res)) : null;
      const frame = { op: 'pub', e, keep: o.keep ? 1 : 0, ref, own: o.own, notify: o.notify ? 1 : 0, ...(o.to ? { to: o.to } : {}) };
      if (ref) pending.set(ref, frame);
      out(frame, !!o.keep);
      return seq;
    },
    /** Remember a small value (e.g. my read receipt); others get it on join. */
    async setKv(key: string, value: unknown) {
      if (closed || listen) return;
      out({ op: 'set', key, e: await seal((await keys).key, value) }, false);
    },
    /**
     * Replace the room's music state, built on version `ver`. Resolves false if someone
     * changed it first (the newer state has then already arrived through onMusic).
     */
    async musicSet(ver: number, value: unknown): Promise<boolean> {
      if (closed || !synced) return false; // listen-only sockets too: music playing from a room in the background
      const ref = randId(8);
      const done = new Promise<boolean>((res) => {
        musicAcks.set(ref, res);
        setTimeout(() => { if (musicAcks.delete(ref)) res(false); }, 10000);
      });
      raw({ op: 'mset', ver, ref, e: await seal((await keys).key, value) });
      return done;
    },
    musicVersion: () => musicVer,
    /** Our estimate of the server's clock, in ms. */
    serverNow: () => Date.now() + clockSkew,
    /** Delete my own event/blobs on the server (needs the ownership secret). */
    redact(secret: string, seq?: number, blobs: string[] = []) {
      out({ op: 'redact', secret, seq, blobs }, true);
    },
    async putBlob(id: string, dataUrl: string, own?: string) {
      if (closed || listen || !dataUrl) return;
      out({ op: 'put', id, data: await seal((await keys).key, dataUrl), own }, true);
    },
    /** Resolves to the image data URL, or null if the server no longer has it. */
    getBlob(id: string): Promise<string | null> {
      return new Promise((resolve) => {
        const list = blobWaiters.get(id) || [];
        list.push(resolve);
        blobWaiters.set(id, list);
        if (list.length === 1) out({ op: 'get', id }, true);
        setTimeout(() => resolve(null), 20000);
      });
    },
    /** Load up to `limit` kept events older than `before`. */
    older(before: number, limit: number): Promise<{ count: number; first: number }> {
      return new Promise((resolve) => {
        if (!synced) return resolve({ count: 0, first });
        olderWaiter = resolve;
        raw({ op: 'older', before, limit });
        setTimeout(() => { if (olderWaiter === resolve) { olderWaiter = null; resolve({ count: 0, first }); } }, 15000);
      });
    },
    setPush(sub: PushSubscriptionJSON | null) {
      if (sub) { pushSub = sub; raw({ op: 'push-sub', device: identity.device, sub }); }
      else { pushSub = null; raw({ op: 'push-unsub', device: identity.device }); }
    },
    topic: async () => (await keys).topic,
    key: async () => (await keys).key,
    connected: () => synced,
    cursor: () => cursor,
    first: () => first,
    close() {
      closed = true;
      clearInterval(pingTimer);
      clearTimeout(pongTimer);
      clearTimeout(retryTimer);
      removeEventListener('offline', onOffline);
      removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      try { ws?.close(1000); } catch {}
      ws = null;
    },
  };
}
