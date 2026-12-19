export const enc = new TextEncoder();
export const dec = new TextDecoder();

export const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export const sha256 = async (s) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? enc.encode(s) : s));

export const toB64 = (u8) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
