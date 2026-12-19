/** End-to-end encryption with the room key from the invite link. The server
 * only learns `topic` (a hash) and opaque ciphertext. */
import { APP_ID } from '../config.js';
import { dec, enc, fromB64, hex, sha256, toB64 } from '../utils/crypto.js';

export async function deriveRoom(r, k) {
  const topic = hex(await sha256('chat-nhanh-relay|' + APP_ID + '|' + r + '|' + k));
  const key = await crypto.subtle.importKey('raw', await sha256('chat-nhanh-key|' + r + '|' + k), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { topic, key };
}

export async function seal(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value))));
  return toB64(iv) + '.' + toB64(ct);
}

/** Decrypt; throws on a wrong key or tampered data. */
export async function open(key, sealed) {
  const [iv, ct] = String(sealed).split('.');
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(ct))));
}
