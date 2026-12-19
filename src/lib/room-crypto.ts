/** End-to-end encryption with the room key from the invite link. The server
 * only learns `topic` (a hash) and opaque ciphertext. Used by the page and the
 * service worker (to show pushed messages). */
import { APP_ID } from '../config';
import { dec, enc, fromB64, hex, sha256, toB64, type Bytes } from './crypto';

export interface RoomKeys { topic: string; key: CryptoKey }

export async function deriveRoom(r: string, k: string): Promise<RoomKeys> {
  const topic = hex(await sha256('chat-nhanh-relay|' + APP_ID + '|' + r + '|' + k));
  const key = await crypto.subtle.importKey('raw', await sha256('chat-nhanh-key|' + r + '|' + k), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { topic, key };
}

export async function seal(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value))));
  return toB64(iv) + '.' + toB64(ct);
}

/** Decrypt; throws on a wrong key or tampered data. */
export async function open<T = unknown>(key: CryptoKey, sealed: string): Promise<T> {
  const [iv, ct] = String(sealed).split('.');
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(ct))));
}

/** Binary variant for files: iv (12 bytes) ‖ ciphertext. */
export async function sealBytes(key: CryptoKey, data: ArrayBuffer | Bytes): Promise<Bytes> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}
export async function openBytes(key: CryptoKey, data: Bytes): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, key, data.subarray(12));
}
