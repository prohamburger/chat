import { describe, expect, it } from 'vitest';
import { EDIT_WINDOW_MS } from '@/config';
import { canModify, fallbackText, msgPreview, sanitizeMsg } from '@/lib/message';

const base = { id: 'm1', uid: 'u1', name: 'Lan', text: 'chào', ts: 1000, reactions: {} };

describe('sanitizeMsg', () => {
  it('rejects junk', () => {
    expect(sanitizeMsg(null)).toBeNull();
    expect(sanitizeMsg({ id: 'x', text: '   ' })).toBeNull();
    expect(sanitizeMsg({ text: 'hi' })).toBeNull();
  });
  it('keeps the known fields and caps future timestamps', () => {
    const m = sanitizeMsg({ ...base, ts: 9e15, extra: 1 }, 5000)!;
    expect(m.ts).toBe(65000);
    expect(m).not.toHaveProperty('extra');
  });
  it('keeps only allowed reactions', () => {
    const m = sanitizeMsg({ ...base, reactions: { '👍': [{ u: 'a', n: 'A' }], '💩': [{ u: 'b', n: 'B' }] } })!;
    expect(Object.keys(m.reactions)).toEqual(['👍']);
  });
  it('validates attachments', () => {
    const m = sanitizeMsg({ ...base, file: { i: 'f1', name: 'a.pdf', size: 10, type: 'bad type<>' }, voice: { i: 'v1', dur: 9999, size: 1, type: 'audio/webm;codecs=opus' }, st: 'nope' })!;
    expect(m.file).toEqual({ i: 'f1', name: 'a.pdf', size: 10, type: 'application/octet-stream' });
    expect(m.voice?.dur).toBe(3600);
    expect(m.voice?.type).toBe('audio/webm;codecs=opus');
    expect(m.st).toBeUndefined();
  });
  it('a recalled message keeps no content', () => {
    const m = sanitizeMsg({ ...base, deleted: true, img: { i: 'x', w: 1, h: 1 } })!;
    expect(m.deleted).toBe(true);
    expect(m.img).toBeUndefined();
  });
});

describe('previews', () => {
  it('describes attachments', () => {
    expect(msgPreview({ text: '', file: { i: 'f', name: 'a.pdf', size: 1, type: 'x/y' } })).toBe('[Tệp] a.pdf');
    expect(msgPreview({ text: '', voice: { i: 'v', dur: 3, size: 1, type: 'audio/webm' } })).toBe('[Tin nhắn thoại]');
    expect(msgPreview({ text: 'x', deleted: true })).toBe('Tin nhắn đã thu hồi');
    expect(fallbackText({ text: '', img: { i: 'i', w: 1, h: 1 } })).toBe('[Ảnh]');
  });
});

describe('canModify', () => {
  it('only the author, within the window, if not recalled', () => {
    const now = 1000 + EDIT_WINDOW_MS - 1;
    expect(canModify({ ...base }, 'u1', now)).toBe(true);
    expect(canModify({ ...base }, 'u2', now)).toBe(false);
    expect(canModify({ ...base }, 'u1', 1000 + EDIT_WINDOW_MS + 1)).toBe(false);
    expect(canModify({ ...base, deleted: true }, 'u1', now)).toBe(false);
  });
});
