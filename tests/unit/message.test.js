import { describe, expect, it } from 'vitest';
import { fallbackText, msgPreview, sanitizeMsg } from '../../src/core/message.js';

const base = { id: 'abc', uid: 'u1', name: 'An', text: 'xin chào', ts: 1000 };

describe('sanitizeMsg', () => {
  it('keeps a valid message', () => {
    expect(sanitizeMsg(base, 5000)).toEqual({ ...base, reactions: {} });
  });
  it('rejects missing id or empty text', () => {
    expect(sanitizeMsg({ ...base, id: '' })).toBeNull();
    expect(sanitizeMsg({ ...base, text: '   ' })).toBeNull();
    expect(sanitizeMsg('nope')).toBeNull();
  });
  it('clamps timestamps from the future and fills bad ones', () => {
    expect(sanitizeMsg({ ...base, ts: 10_000_000 }, 5000).ts).toBe(65000);
    expect(sanitizeMsg({ ...base, ts: 'x' }, 5000).ts).toBe(5000);
  });
  it('only keeps known reactions', () => {
    const m = sanitizeMsg({ ...base, reactions: { '👍': [{ u: 'u2', n: 'Bình' }, { bad: 1 }], '💣': [{ u: 'u3' }] } });
    expect(m.reactions).toEqual({ '👍': [{ u: 'u2', n: 'Bình' }] });
  });
  it('keeps known stickers only and bounds image size', () => {
    expect(sanitizeMsg({ ...base, st: 'love' }).st).toBe('love');
    expect(sanitizeMsg({ ...base, st: 'nope' }).st).toBeUndefined();
    expect(sanitizeMsg({ ...base, img: { i: 'p1', w: 99999, h: -5 } }).img).toEqual({ i: 'p1', w: 4096, h: 1 });
  });
  it('defaults names', () => {
    expect(sanitizeMsg({ ...base, name: '' }).name).toBe('Ẩn danh');
    expect(sanitizeMsg({ ...base, re: { id: 'x', text: 'hi' } }).re).toEqual({ id: 'x', name: 'Ẩn danh', text: 'hi' });
  });
});

describe('previews', () => {
  it('describe stickers and images', () => {
    expect(msgPreview({ st: 'love', text: '' })).toBe('[Sticker] Yêu quá');
    expect(msgPreview({ img: { i: 'p' }, text: '[Ảnh]' })).toBe('[Ảnh]');
    expect(msgPreview({ text: 'hi' })).toBe('hi');
    expect(fallbackText({ st: 'hi', text: '' })).toBe('[Sticker: Xin chào!]');
    expect(fallbackText({ img: { i: 'p' }, text: '' })).toBe('[Ảnh]');
  });
});
