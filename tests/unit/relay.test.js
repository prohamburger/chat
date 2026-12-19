import { describe, expect, it } from 'vitest';
import { pickRelays } from '../../src/net/relay-bus.js';

describe('pickRelays', () => {
  const urls = Array.from({ length: 20 }, (_, i) => 'wss://r' + i);
  it('is deterministic for a room and wraps around the list', () => {
    const topic = '00000000' + '00000011' + 'ff';
    expect(pickRelays(topic, 5, urls)).toEqual(['wss://r17', 'wss://r18', 'wss://r19', 'wss://r0', 'wss://r1']);
    expect(pickRelays(topic, 5, urls)).toEqual(pickRelays(topic, 5, urls));
  });
  it('never returns more relays than exist', () => {
    expect(pickRelays('0'.repeat(16), 50, urls)).toHaveLength(20);
  });
});
