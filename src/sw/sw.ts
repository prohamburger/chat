/// <reference lib="webworker" />
/**
 * Service worker:
 *  - app shell cache, so the installed app opens offline (network first for pages,
 *    cache first for hashed assets);
 *  - Web Push: the payload is {t: room topic, e?: encrypted event}. The room
 *    links saved by the page (Cache Storage) let us find the room and decrypt
 *    the message locally, so the server never sees what the notification says.
 */
import { deriveRoom, open } from '@/lib/room-crypto';
import { msgPreview, sanitizeMsg } from '@/lib/message';

declare const self: ServiceWorkerGlobalScope;

const SHELL = 'cn-shell-v1';
const ROOMS_CACHE = 'cn-rooms';
const ROOMS_URL = '/__rooms.json';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('cn-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        (await caches.open(SHELL)).put('/', res.clone());
        return res;
      } catch {
        return (await caches.match('/')) || Response.error();
      }
    })());
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
      return res;
    })());
  }
});

interface SavedRoom { r: string; k: string; name: string }
const derived = new Map<string, Awaited<ReturnType<typeof deriveRoom>>>();

async function findRoom(topic: string) {
  const res = await caches.match(ROOMS_URL, { cacheName: ROOMS_CACHE });
  const rooms: SavedRoom[] = res ? await res.json() : [];
  for (const room of rooms) {
    const id = room.r + '|' + room.k;
    if (!derived.has(id)) derived.set(id, await deriveRoom(room.r, room.k));
    const d = derived.get(id)!;
    if (d.topic === topic) return { room, key: d.key };
  }
  return null;
}

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let data: { t?: string; e?: string } = {};
    try { data = e.data?.json() ?? {}; } catch {}
    const found = data.t ? await findRoom(data.t) : null;
    let title = found?.room.name || 'Chat nhanh';
    let body = 'Bạn có tin nhắn mới';
    if (found && data.e) {
      try {
        const env = await open<{ t: string; d: unknown }>(found.key, data.e);
        const m = env.t === 'msg' ? sanitizeMsg(env.d) : null;
        if (m) body = m.name + ': ' + msgPreview(m);
      } catch {}
    }
    // A focused window on this room already shows the message.
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (found && wins.some((w) => w.focused && w.visibilityState === 'visible' && w.url.includes('r=' + found.room.r))) return;
    if (!found) title = 'Chat nhanh';
    const url = found ? '/#' + new URLSearchParams({ r: found.room.r, k: found.room.k }).toString() : '/';
    await self.registration.showNotification(title, {
      body,
      tag: data.t || 'chat',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      data: { url },
      ...({ renotify: true } as object),
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url: string = e.notification.data?.url || '/';
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins[0];
    if (win) {
      await win.focus();
      win.postMessage({ type: 'open', url });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
