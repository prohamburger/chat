/** Bytes backed by a plain ArrayBuffer (what WebCrypto and fetch accept). */
export type Bytes = Uint8Array<ArrayBuffer>;

export const enc = new TextEncoder();
export const dec = new TextDecoder();

export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export const sha256 = async (s: string | Bytes): Promise<Bytes> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? enc.encode(s) : s));

export const sha256hex = async (s: string) => hex(await sha256(s));

export function toB64(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function b64urlToBytes(s: string): Bytes {
  const p = s.replace(/-/g, '+').replace(/_/g, '/');
  return fromB64(p + '='.repeat((4 - (p.length % 4)) % 4));
}
