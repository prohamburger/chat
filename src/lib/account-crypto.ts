/**
 * Keys that keep rooms end-to-end encrypted once there are accounts.
 *
 *  - Account key (AK): 32 random bytes made on the first device. Every copy of
 *    a room key the server keeps for me is sealed with it. Devices of the same
 *    account share it; the server never gets it in the clear.
 *  - Identity key pair (ECDH P-256): the public half is on the server, the
 *    private half is in the "vault" (sealed with AK). Two people derive the same
 *    key from it to seal invites for each other.
 *  - Recovery code: 20 random characters shown once. The server keeps AK sealed
 *    with a key stretched from it, so a new device can get AK without another
 *    device.
 *  - Adding a device: the new device shows a one-time public key, a signed-in
 *    device seals AK to it.
 */
import { enc, fromB64, toB64, type Bytes } from './crypto';
import { open, seal } from './room-crypto';

export { open, seal };

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

export function randomB64(n = 32): string {
  return toB64(crypto.getRandomValues(new Uint8Array(n)));
}

export async function aesKey(rawB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromB64(rawB64), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/* ---- identity key pair ---- */

export interface Identity { pub: string; priv: JsonWebKey }

export async function newIdentity(): Promise<Identity> {
  const kp = (await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    pub: toB64(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))),
    priv: await crypto.subtle.exportKey('jwk', kp.privateKey),
  };
}

const importPriv = (jwk: JsonWebKey) => crypto.subtle.importKey('jwk', jwk, ECDH, false, ['deriveBits']);
const importPub = (b64: string) => crypto.subtle.importKey('raw', fromB64(b64), ECDH, false, []);

/** The AES key two parties share: ECDH, then HKDF with a purpose label. */
export async function sharedKey(myPriv: JsonWebKey, theirPub: string, purpose: string): Promise<CryptoKey> {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importPub(theirPub) } as never, await importPriv(myPriv), 256);
  const hkdf = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('chat-nhanh-v2') as Bytes, info: enc.encode(purpose) as Bytes },
    hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/* ---- recovery code ---- */

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

export function newRecoveryCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(20));
  const s = Array.from(b, (x) => ALPHABET[x % 32]).join('');
  return s.match(/.{5}/g)!.join('-');
}
export const normalizeRecoveryCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').slice(0, 20);

export async function recoveryKey(code: string, userId: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(normalizeRecoveryCode(code)) as Bytes, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 200_000, salt: enc.encode('chat-nhanh-recovery|' + userId) as Bytes },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/* ---- sealing for a one-time key (join requests) ---- */

export async function sealTo(pub: string, value: unknown, purpose: string): Promise<string> {
  const eph = await newIdentity();
  return eph.pub + '.' + (await seal(await sharedKey(eph.priv, pub, purpose), value));
}
export async function openFrom<T>(sealed: string, myPriv: JsonWebKey, purpose: string): Promise<T> {
  const i = sealed.indexOf('.');
  return open<T>(await sharedKey(myPriv, sealed.slice(0, i), purpose), sealed.slice(i + 1));
}

/* ---- adding a device ---- */

/** Existing device: seal the account key to the new device's one-time key. */
export async function sealForDevice(accountKeyB64: string, devicePub: string): Promise<string> {
  const eph = await newIdentity();
  const k = await sharedKey(eph.priv, devicePub, 'link');
  return eph.pub + '.' + (await seal(k, { ak: accountKeyB64 }));
}
/** New device: open what the other device sent. */
export async function openFromDevice(reply: string, myPriv: JsonWebKey): Promise<string> {
  const i = reply.indexOf('.');
  const k = await sharedKey(myPriv, reply.slice(0, i), 'link');
  const { ak } = await open<{ ak: string }>(k, reply.slice(i + 1));
  return ak;
}
