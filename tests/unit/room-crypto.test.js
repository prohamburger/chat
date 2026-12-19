import { describe, expect, it } from 'vitest';
import { deriveRoom, open, seal } from '../../src/net/room-crypto.js';
import { roomSocketUrl } from '../../src/net/server-bus.js';

describe('room encryption', () => {
  it('derives the same room topic for the same link, different for others', async () => {
    const a = await deriveRoom('room1', 'key1');
    expect(a.topic).toMatch(/^[0-9a-f]{64}$/);
    expect((await deriveRoom('room1', 'key1')).topic).toBe(a.topic);
    expect((await deriveRoom('room1', 'key2')).topic).not.toBe(a.topic);
  });
  it('round-trips and rejects the wrong key', async () => {
    const a = await deriveRoom('room1', 'key1');
    const b = await deriveRoom('room1', 'key2');
    const sealed = await seal(a.key, { t: 'msg', d: { text: 'chào 👋' } });
    expect(sealed).not.toContain('chào');
    expect(await open(a.key, sealed)).toEqual({ t: 'msg', d: { text: 'chào 👋' } });
    await expect(open(b.key, sealed)).rejects.toThrow();
  });
});

describe('roomSocketUrl', () => {
  const topic = 'a'.repeat(64);
  it('uses wss for https pages and marks listen-only sockets', () => {
    expect(roomSocketUrl(topic, false, 'https://chat.example.dev/any/path')).toBe('wss://chat.example.dev/api/room/' + topic);
    expect(roomSocketUrl(topic, true, 'http://localhost:5173')).toBe('ws://localhost:5173/api/room/' + topic + '?listen=1');
  });
});
