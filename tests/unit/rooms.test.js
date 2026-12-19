import { describe, expect, it } from 'vitest';
import { defaultRoomName, inviteLink, parseHash } from '../../src/core/rooms.js';

describe('room links', () => {
  it('round-trips through the invite link', () => {
    const link = inviteLink({ r: 'abc123', k: 'key-1', name: 'Hội bạn' }, 'https://x.test/chat/');
    expect(parseHash(new URL(link).hash)).toEqual({ r: 'abc123', k: 'key-1', n: 'Hội bạn' });
  });
  it('rejects links without room or key and strips odd characters', () => {
    expect(parseHash('#r=abc')).toBeNull();
    expect(parseHash('#r=a<b>c&k=k').r).toBe('abc');
  });
  it('names rooms from their id', () => {
    expect(defaultRoomName('xyzw1234')).toBe('Phòng XYZW');
  });
});
