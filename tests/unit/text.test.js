import { describe, expect, it } from 'vitest';
import { chunkByJsonSize, chunkString, clean, dayLabel, isJumboEmoji, randId } from '../../src/utils/text.js';

describe('clean', () => {
  it('drops control characters but keeps tabs and newlines', () => {
    expect(clean('a\u0000b\u0007c\td\ne', 100)).toBe('abc\td\ne');
  });
  it('caps length and handles null', () => {
    expect(clean('abcdef', 3)).toBe('abc');
    expect(clean(null, 5)).toBe('');
  });
});

describe('randId', () => {
  it('has the requested length and an unambiguous alphabet', () => {
    const id = randId(40);
    expect(id).toHaveLength(40);
    expect(id).toMatch(/^[a-km-z2-9]+$/);
  });
});

describe('chunkString', () => {
  it('splits and rejoins losslessly', () => {
    const s = 'x'.repeat(13005);
    const parts = chunkString(s, 6000);
    expect(parts.map((p) => p.length)).toEqual([6000, 6000, 1005]);
    expect(parts.join('')).toBe(s);
  });
});

describe('chunkByJsonSize', () => {
  it('keeps every group under the limit and the order intact', () => {
    const list = Array.from({ length: 50 }, (_, i) => ({ i, t: 'y'.repeat(300) }));
    const groups = chunkByJsonSize(list, 2000);
    expect(groups.flat()).toEqual(list);
    for (const g of groups) expect(JSON.stringify(g).length).toBeLessThanOrEqual(2000);
  });
  it('puts an oversized item in a group of its own', () => {
    const big = { t: 'z'.repeat(5000) };
    expect(chunkByJsonSize([{ a: 1 }, big, { b: 2 }], 1000)).toEqual([[{ a: 1 }], [big], [{ b: 2 }]]);
  });
});

describe('isJumboEmoji', () => {
  it('accepts short emoji-only text', () => {
    expect(isJumboEmoji('😂')).toBe(true);
    expect(isJumboEmoji('👍🏽 ❤️')).toBe(true);
  });
  it('rejects text and long runs', () => {
    expect(isJumboEmoji('ok 😂')).toBe(false);
    expect(isJumboEmoji('123')).toBe(false);
    expect(isJumboEmoji('😂'.repeat(10))).toBe(false);
  });
});

describe('dayLabel', () => {
  const now = new Date(2026, 11, 18, 10);
  it('names today and yesterday', () => {
    expect(dayLabel(new Date(2026, 11, 18, 1).getTime(), now)).toBe('Hôm nay');
    expect(dayLabel(new Date(2026, 11, 17, 23).getTime(), now)).toBe('Hôm qua');
  });
});
