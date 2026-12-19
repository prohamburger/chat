/**
 * PWA service worker and Web Push.
 * The service worker (src/sw/sw.ts) needs the room links to turn a push into a
 * readable notification, so the page keeps a copy of the saved rooms in Cache Storage.
 */
import { SERVER_URL } from '@/config';
import { b64urlToBytes } from '@/lib/crypto';
import type { Room } from '@/types';

export const ROOMS_CACHE = 'cn-rooms';
export const ROOMS_URL = '/__rooms.json';

export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return null;
  try { return await navigator.serviceWorker.register('/sw.js'); } catch (e) { console.warn('[sw]', e); return null; }
}

export async function shareRoomsWithWorker(rooms: Room[]) {
  if (!('caches' in window)) return;
  try {
    const c = await caches.open(ROOMS_CACHE);
    await c.put(ROOMS_URL, new Response(JSON.stringify(rooms.map(({ r, k, name }) => ({ r, k, name }))), { headers: { 'Content-Type': 'application/json' } }));
  } catch {}
}

async function vapidKey(): Promise<string | null> {
  const res = await fetch(new URL('/api/push/key', SERVER_URL || location.origin));
  if (!res.ok) return null;
  return (await res.json()).key || null;
}

export async function currentSubscription(): Promise<PushSubscriptionJSON | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? sub.toJSON() : null;
}

/** Ask permission and subscribe. Returns the subscription, or a reason it failed. */
export async function subscribePush(): Promise<PushSubscriptionJSON | 'unsupported' | 'denied' | 'error'> {
  if (!pushSupported()) return 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  try {
    const reg = (await navigator.serviceWorker.getRegistration()) || (await registerServiceWorker());
    if (!reg) return 'unsupported';
    await navigator.serviceWorker.ready;
    const key = await vapidKey();
    if (!key) return 'unsupported';
    const sub = (await reg.pushManager.getSubscription()) ||
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(key) as BufferSource }));
    return sub.toJSON();
  } catch (e) {
    console.warn('[push]', e);
    return 'error';
  }
}

export async function unsubscribePush() {
  const reg = await navigator.serviceWorker?.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
}
