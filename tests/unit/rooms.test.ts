import { describe, expect, it } from 'vitest';
import { defaultRoomName, inviteLink, parseHash } from '@/lib/rooms';
import { deriveRoom, open, openBytes, seal, sealBytes } from '@/lib/room-crypto';

describe('room links', () => {
  it('round-trips an invite link', () => {
    const link = inviteLink({ r: 'abc123', k: 'key-1', name: 'Nhóm bạn' }, 'https://x.dev/');
    expect(parseHash(new URL(link).hash)).toEqual({ r: 'abc123', k: 'key-1', n: 'Nhóm bạn' });
  });
  it('rejects incomplete links and strips odd characters', () => {
    expect(parseHash('#r=abc')).toBeNull();
    expect(parseHash('#r=a<b>c&k=z')?.r).toBe('abc');
  });
  it('has a default name', () => expect(defaultRoomName('abcd99')).toBe('Phòng ABCD'));
});

describe('room crypto', () => {
  it('derives the same topic and key from the same link', async () => {
    const a = await deriveRoom('r1', 'k1');
    const b = await deriveRoom('r1', 'k1');
    const c = await deriveRoom('r1', 'k2');
    expect(a.topic).toBe(b.topic);
    expect(a.topic).toMatch(/^[0-9a-f]{64}$/);
    expect(c.topic).not.toBe(a.topic);
    expect(await open(b.key, await seal(a.key, { hi: 'chào' }))).toEqual({ hi: 'chào' });
  });
  it('fails with the wrong key', async () => {
    const a = await deriveRoom('r1', 'k1');
    const c = await deriveRoom('r1', 'k2');
    await expect(open(c.key, await seal(a.key, 1))).rejects.toThrow();
  });
  it('encrypts files', async () => {
    const { key } = await deriveRoom('r', 'k');
    const data = new Uint8Array([1, 2, 3, 250]);
    const sealed = await sealBytes(key, data);
    expect(sealed.length).toBe(12 + 4 + 16);
    expect(new Uint8Array(await openBytes(key, sealed))).toEqual(data);
  });
});
