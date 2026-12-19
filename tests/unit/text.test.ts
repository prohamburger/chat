import { describe, expect, it } from 'vitest';
import { clean, colorFor, dayLabel, fmtDuration, fmtSize, isJumboEmoji, randId, textParts } from '@/lib/text';

describe('text helpers', () => {
  it('randId has the requested length and safe characters', () => {
    const id = randId(14);
    expect(id).toHaveLength(14);
    expect(id).toMatch(/^[a-z2-9]+$/);
  });
  it('clean drops control characters and caps length', () => {
    expect(clean('a\u0000b\nc\td', 100)).toBe('ab\nc\td');
    expect(clean('abcdef', 3)).toBe('abc');
    expect(clean(undefined, 5)).toBe('');
  });
  it('colorFor is stable', () => {
    expect(colorFor('Lan')).toBe(colorFor('Lan'));
    expect(colorFor('Lan')).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('labels today and yesterday', () => {
    const now = new Date(2026, 11, 19, 10);
    expect(dayLabel(new Date(2026, 11, 19, 8).getTime(), now)).toBe('Hôm nay');
    expect(dayLabel(new Date(2026, 11, 18, 23).getTime(), now)).toBe('Hôm qua');
  });
  it('detects emoji-only messages', () => {
    expect(isJumboEmoji('😂😂')).toBe(true);
    expect(isJumboEmoji('👍🏽')).toBe(true);
    expect(isJumboEmoji('ok 😂')).toBe(false);
    expect(isJumboEmoji('123')).toBe(false);
  });
  it('formats sizes and durations', () => {
    expect(fmtSize(500)).toBe('500 B');
    expect(fmtSize(2048)).toBe('2.0 KB');
    expect(fmtSize(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(fmtDuration(0)).toBe('0:00');
    expect(fmtDuration(75.4)).toBe('1:15');
  });
  it('finds links without trailing punctuation', () => {
    const p = textParts('xem https://vd.com/a?b=1, nhé');
    expect(p.map((x) => x.t)).toEqual(['xem ', 'https://vd.com/a?b=1', ', nhé']);
    expect(p[1].href).toBe('https://vd.com/a?b=1');
    expect(textParts('vào www.vd.vn')[1].href).toBe('https://www.vd.vn/');
  });
  it('never makes javascript: links', () => {
    expect(textParts('javascript:alert(1)').every((x) => !x.href)).toBe(true);
  });
  it('marks search matches, case-insensitively', () => {
    const p = textParts('Xin chào CHÀO bạn', 'chào');
    expect(p.filter((x) => x.mark).map((x) => x.t)).toEqual(['chào', 'CHÀO']);
    expect(p.map((x) => x.t).join('')).toBe('Xin chào CHÀO bạn');
  });
});
