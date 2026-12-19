import { createRequire } from 'node:module';
import { createECDH, randomBytes, createPublicKey, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// The reference implementation of RFC 8188 (used by the web-push library), as an independent decoder.
const ece = createRequire(import.meta.url)('http_ece');
import { b64u, encryptPayload, isPushSubscription, vapidAuthorization } from '../../worker/push';

/** A browser-side subscription: its own P-256 key and auth secret. */
function fakeBrowser() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const sub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
    keys: { p256dh: b64u.encode(ecdh.getPublicKey()), auth: b64u.encode(auth) },
  };
  return { ecdh, auth, sub };
}

describe('web push payload encryption (aes128gcm)', () => {
  it('is decrypted by the reference implementation', async () => {
    const { ecdh, auth, sub } = fakeBrowser();
    const msg = JSON.stringify({ t: 'a'.repeat(64), e: 'x'.repeat(2500) });
    const body = await encryptPayload(sub, new TextEncoder().encode(msg));
    const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ecdh, authSecret: auth });
    expect(plain.toString('utf8')).toBe(msg);
  });

  it('cannot be read with another browser key', async () => {
    const a = fakeBrowser(), b = fakeBrowser();
    const body = await encryptPayload(a.sub, new TextEncoder().encode('bí mật'));
    expect(() => ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: b.ecdh, authSecret: a.auth })).toThrow();
  });
});

describe('VAPID', () => {
  it('signs a valid ES256 JWT for the push service origin', async () => {
    const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const vapid = { publicKey: b64u.encode(raw), privateKey: jwk.d!, subject: 'https://chat.example' };
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', vapid, 1_700_000_000_000);
    const [, jwt, k] = header.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(vapid.publicKey);
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(new TextDecoder().decode(b64u.decode(p)))).toEqual({
      aud: 'https://fcm.googleapis.com', exp: 1_700_000_000 + 12 * 3600, sub: 'https://chat.example',
    });
    const pub = createPublicKey({ key: await crypto.subtle.exportKey('jwk', kp.publicKey), format: 'jwk' });
    const ok = verify('sha256', Buffer.from(h + '.' + p), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(b64u.decode(s)));
    expect(ok).toBe(true);
  });

  it('validates subscriptions', () => {
    expect(isPushSubscription(fakeBrowser().sub)).toBe(true);
    expect(isPushSubscription({ endpoint: 'http://insecure', keys: { p256dh: 'a', auth: 'b' } })).toBe(false);
    expect(isPushSubscription(null)).toBe(false);
  });
});
