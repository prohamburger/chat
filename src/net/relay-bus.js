/**
 * WebSocket relay fallback.
 *
 * Direct WebRTC links are often blocked (4G CGNAT, office firewalls, routers
 * without hairpin NAT). Every member also keeps WebSockets open to a few public
 * Nostr relays and broadcasts the same events there, end-to-end encrypted with
 * the room key (AES-GCM). Receivers de-duplicate, so peers that do connect
 * directly just get each event twice. Ephemeral kinds: relays don't store them.
 */
import { defaultRelayUrls } from 'trystero';
import { schnorr } from '@noble/secp256k1';
import { APP_ID, BAD_RELAYS, RELAYS_PER_ROOM } from '../config.js';
import { clean, randId } from '../utils/text.js';
import { dec, enc, fromB64, hex, sha256, toB64 } from '../utils/crypto.js';
import { me } from '../core/identity.js';

/** Identifies this page load, so we ignore our own echoes. */
const SESSION = randId(12);

/** Relays used by a room: same room → same subset for everyone. */
export function pickRelays(topicHex, limit, urls = defaultRelayUrls.filter((u) => !BAD_RELAYS.has(u))) {
  const start = parseInt(topicHex.slice(8, 16), 16) % urls.length;
  return Array.from({ length: Math.min(limit, urls.length) }, (_, i) => urls[(start + i) % urls.length]);
}

/**
 * @param {string} r room id
 * @param {string} k room key
 * @param {(type: string, data: any, uid: string) => void} onData
 * @param {number} relayLimit how many relays to use
 */
export function createRelayBus(r, k, onData, relayLimit = RELAYS_PER_ROOM) {
  let closed = false;
  const socks = new Map(); // url -> WebSocket
  const seen = new Set();
  let pending = []; // [ts, frame] sent before any socket was open
  const { secretKey, publicKey } = schnorr.keygen();
  const pubkey = hex(publicKey);
  const subId = randId(10);
  const ready = (async () => {
    const topic = hex(await sha256('chat-nhanh-relay|' + APP_ID + '|' + r + '|' + k));
    const key = await crypto.subtle.importKey('raw', await sha256('chat-nhanh-key|' + r + '|' + k), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const kind = 20000 + (parseInt(topic.slice(0, 8), 16) % 10000);
    return { topic, key, kind, urls: pickRelays(topic, relayLimit) };
  })();

  const connect = (url, ctx, delay = 3000) => {
    if (closed) return;
    let ws;
    try { ws = new WebSocket(url); } catch { return; }
    socks.set(url, ws);
    ws.onopen = () => {
      delay = 3000;
      ws.send(JSON.stringify(['REQ', subId, { kinds: [ctx.kind], '#x': [ctx.topic], since: Math.floor(Date.now() / 1000) - 30 }]));
      const now = Date.now();
      pending = pending.filter(([t]) => now - t < 30000);
      for (const [, f] of pending) ws.send(f);
    };
    ws.onmessage = async (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m[0] === 'OK' && m[2] === false) { console.warn('[relay refused]', url, m[3]); return; }
      if (m[0] !== 'EVENT' || m[1] !== subId || !m[2]) return;
      const e = m[2];
      if (seen.has(e.id) || e.kind !== ctx.kind || !e.tags?.some((t) => t[0] === 'x' && t[1] === ctx.topic)) return;
      seen.add(e.id);
      if (seen.size > 5000) seen.clear();
      try {
        const [iv, ct] = String(e.content).split('.');
        const p = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, ctx.key, fromB64(ct))));
        if (p && p.s !== SESSION && typeof p.t === 'string') onData(p.t, p.d, clean(p.u, 40));
      } catch { /* not ours / wrong key */ }
    };
    ws.onclose = () => {
      if (socks.get(url) === ws) socks.delete(url);
      if (!closed) setTimeout(() => connect(url, ctx, Math.min(delay * 2, 120000)), delay);
    };
    ws.onerror = () => {};
  };
  ready.then((ctx) => { for (const u of ctx.urls) connect(u, ctx); }).catch((e) => console.warn('relay bus', e));

  return {
    async send(t, d) {
      if (closed) return;
      const ctx = await ready;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, ctx.key, enc.encode(JSON.stringify({ s: SESSION, u: me.uid, t, d }))));
      const ev = { kind: ctx.kind, tags: [['x', ctx.topic]], created_at: Math.floor(Date.now() / 1000), content: toB64(iv) + '.' + toB64(ct), pubkey };
      const id = await sha256(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]));
      const frame = JSON.stringify(['EVENT', { ...ev, id: hex(id), sig: hex(await schnorr.signAsync(id, secretKey)) }]);
      let sent = 0;
      for (const ws of socks.values()) if (ws.readyState === 1) { ws.send(frame); sent++; }
      if (!sent) pending.push([Date.now(), frame]);
    },
    openCount: () => [...socks.values()].filter((ws) => ws.readyState === 1).length,
    close() {
      closed = true;
      for (const ws of socks.values()) try { ws.close(); } catch {}
      socks.clear();
    },
  };
}
