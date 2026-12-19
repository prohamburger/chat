/**
 * Chat nhanh server: a Cloudflare Worker in front of one Durable Object per room
 * (worker/room.ts). It also serves the built site (dist/) as static assets.
 *
 * The server never sees plaintext. From the invite link the browser derives
 *   topic = SHA-256(room id + key)  → which room object to use
 *   key   = AES-GCM key             → stays in the browser
 * and sends only opaque encrypted strings and blobs.
 *
 * Routes:
 *   GET  /api/health
 *   GET  /api/push/key                       VAPID public key for push subscriptions
 *   GET  /api/room/<topic>                   WebSocket (protocol in worker/room.ts)
 *   PUT  /api/room/<topic>/file/<id>?own=…   upload an encrypted file
 *   GET  /api/room/<topic>/file/<id>         download it
 *   /api/config, /api/auth/*, /api/me …       accounts, friends, room lists (worker/api.ts, D1)
 *   /api/yt/suggest|search|info              YouTube lookups for listening together (worker/youtube.ts)
 */
import { handleApi, type ApiEnv } from './api';
import { handleYouTube, type YtEnv } from './youtube';

export { ChatRoom } from './room';

export interface Env extends ApiEnv, YtEnv {
  ROOMS: DurableObjectNamespace;
  ALLOWED_ORIGINS?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

const ROOM_PATH = /^\/api\/room\/([0-9a-f]{64})(\/file\/[a-z0-9]{6,40})?$/;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/health') return Response.json({ ok: true });
    if (url.pathname === '/api/push/key') {
      return env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
        ? Response.json({ key: env.VAPID_PUBLIC_KEY })
        : Response.json({ key: null });
    }
    if (url.pathname.startsWith('/api/yt/')) return handleYouTube(req, url, env);
    const m = url.pathname.match(ROOM_PATH);
    if (!m) return url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/room/') ? handleApi(req, url, env) : new Response('Not found', { status: 404 });
    const isFile = !!m[2];
    if (!isFile && req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }
    // Reading a file is harmless (ciphertext); opening sockets and uploading need our origin.
    if (!(isFile && req.method === 'GET') && !originAllowed(req, url, env)) {
      return new Response('Forbidden', { status: 403 });
    }
    const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
    const fwd = new URL(req.url);
    fwd.searchParams.set('topic', m[1]);
    return stub.fetch(new Request(fwd, req));
  },
} satisfies ExportedHandler<Env>;

/** Same host, localhost, or listed in ALLOWED_ORIGINS (comma-separated). */
function originAllowed(req: Request, url: URL, env: Env): boolean {
  const origin = req.headers.get('Origin');
  if (!origin) return true; // non-browser clients
  let o: URL;
  try { o = new URL(origin); } catch { return false; }
  if (o.host === url.host || o.hostname === 'localhost' || o.hostname === '127.0.0.1') return true;
  return (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(o.origin);
}
