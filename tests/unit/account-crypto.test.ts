import { describe, expect, it } from 'vitest';
import {
  aesKey, newIdentity, newRecoveryCode, normalizeRecoveryCode, open, openFromDevice, randomB64, recoveryKey, seal, sealForDevice, sharedKey,
} from '@/lib/account-crypto';

describe('account crypto', () => {
  it('seals with the account key', async () => {
    const k = await aesKey(randomB64(32));
    const box = await seal(k, { r: 'abc', k: 'def', name: 'Phòng' });
    expect(await open(k, box)).toEqual({ r: 'abc', k: 'def', name: 'Phòng' });
    await expect(open(await aesKey(randomB64(32)), box)).rejects.toThrow();
  });

  it('invites: both sides derive the same key, others cannot', async () => {
    const a = await newIdentity();
    const b = await newIdentity();
    const c = await newIdentity();
    const box = await seal(await sharedKey(a.priv, b.pub, 'invite'), { r: 'x' });
    expect(await open(await sharedKey(b.priv, a.pub, 'invite'), box)).toEqual({ r: 'x' });
    await expect(open(await sharedKey(c.priv, a.pub, 'invite'), box)).rejects.toThrow();
    await expect(open(await sharedKey(b.priv, a.pub, 'other'), box)).rejects.toThrow();
  });

  it('recovery code opens the account key, typed loosely', async () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^[A-Z0-9]{5}(-[A-Z0-9]{5}){3}$/);
    const ak = randomB64(32);
    const box = await seal(await recoveryKey(code, 'user1'), { ak });
    const typed = code.toLowerCase().replace(/-/g, ' ');
    expect(normalizeRecoveryCode(typed)).toBe(code.replace(/-/g, ''));
    expect(await open<{ ak: string }>(await recoveryKey(typed, 'user1'), box)).toEqual({ ak });
    await expect(open(await recoveryKey(code, 'user2'), box)).rejects.toThrow();
  });

  it('device linking hands the account key to the new device only', async () => {
    const ak = randomB64(32);
    const dev = await newIdentity();
    const reply = await sealForDevice(ak, dev.pub);
    expect(await openFromDevice(reply, dev.priv)).toBe(ak);
    await expect(openFromDevice(reply, (await newIdentity()).priv)).rejects.toThrow();
  });
});
