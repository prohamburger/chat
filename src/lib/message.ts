import { EDIT_WINDOW_MS, REACTIONS } from '../config';
import { clean } from './text';
import { STICKER_BY_ID } from './stickers';
import type { Message, Reaction } from '../types';

const ID = (v: unknown) => clean(v, 40);
const dim = (v: unknown) => Math.max(1, Math.min(4096, Math.round(Number(v)) || 1));
const MIME = /^[\w.+-]+\/[\w.+-]+$/;
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
/** A per-user record (`uid -> value`) from the cache, each value checked by `ok`. */
function pick<T>(raw: unknown, ok: (x: Record<string, unknown>) => T | null): Record<string, T> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, T> = {};
  for (const [u, x] of Object.entries(raw as Record<string, unknown>).slice(0, 500)) {
    const v = x && typeof x === 'object' ? ok(x as Record<string, unknown>) : null;
    if (v && ID(u)) out[ID(u)] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Validate and normalise a message received from the network. */
export function sanitizeMsg(raw: unknown, now = Date.now()): Message | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const id = ID(m.id), text = clean(m.text, 4000);
  if (!id || !text.trim()) return null;
  let ts = Number(m.ts);
  if (!Number.isFinite(ts)) ts = now;
  ts = Math.min(ts, now + 60000);
  const reactions: Record<string, Reaction[]> = {};
  if (m.reactions && typeof m.reactions === 'object') {
    const rs = m.reactions as Record<string, unknown>;
    for (const e of REACTIONS) {
      const list = rs[e];
      if (Array.isArray(list)) {
        reactions[e] = list.filter((x) => x && typeof x.u === 'string').slice(0, 200).map((x) => ({ u: ID(x.u), n: clean(x.n, 40) }));
      }
    }
  }
  const out: Message = { id, uid: ID(m.uid), name: clean(m.name, 40) || 'Ẩn danh', text, ts, reactions };
  const st = clean(m.st, 20);
  if (st && STICKER_BY_ID.has(st)) out.st = st;
  const img = m.img as Record<string, unknown> | undefined;
  if (img && typeof img === 'object' && ID(img.i)) out.img = { i: ID(img.i), w: dim(img.w), h: dim(img.h) };
  const file = m.file as Record<string, unknown> | undefined;
  if (file && typeof file === 'object' && ID(file.i)) {
    const type = clean(file.type, 100);
    out.file = { i: ID(file.i), name: clean(file.name, 200) || 'tệp', size: Math.max(0, Number(file.size) || 0), type: MIME.test(type) ? type : 'application/octet-stream' };
  }
  const voice = m.voice as Record<string, unknown> | undefined;
  if (voice && typeof voice === 'object' && ID(voice.i)) {
    const type = clean(voice.type, 100);
    out.voice = { i: ID(voice.i), dur: Math.max(0, Math.min(3600, Number(voice.dur) || 0)), size: Math.max(0, Number(voice.size) || 0), type: MIME.test(type.split(';')[0]) ? type : 'audio/webm' };
  }
  const re = m.re as Record<string, unknown> | undefined;
  if (re && typeof re === 'object' && ID(re.id)) out.re = { id: ID(re.id), name: clean(re.name, 40) || 'Ẩn danh', text: clean(re.text, 200) };
  const song = m.song as Record<string, unknown> | undefined;
  if (song && typeof song === 'object' && YT_ID.test(String(song.v))) {
    out.song = { v: String(song.v), t: clean(song.t, 200) || 'YouTube', c: clean(song.c, 100) };
    // Scores and votes arrive as their own events; these copies live in this browser's cache.
    const rates = pick(m.rates, (x) => { const s = Math.round(Number(x.s)); return s >= 1 && s <= 5 ? { n: clean(x.n, 40), s } : null; });
    const again = pick(m.again, (x) => (typeof x.y === 'boolean' ? { n: clean(x.n, 40), y: x.y } : null));
    if (rates) out.rates = rates;
    if (again) out.again = again;
  }
  // Local-only fields kept in this browser's cache.
  if (Number.isInteger(m.seq)) out.seq = m.seq as number;
  if (Number(m.edited) > 0) out.edited = Number(m.edited);
  if (m.deleted === true) { out.deleted = true; delete out.img; delete out.file; delete out.voice; delete out.st; delete out.song; delete out.rates; delete out.again; }
  return out;
}

/** One-line text for a message: reply quotes, previews, notifications. */
export function msgPreview(m: Pick<Message, 'text' | 'st' | 'img' | 'file' | 'voice' | 'deleted'>): string {
  if (m.deleted) return 'Tin nhắn đã thu hồi';
  if (m.st) return '[Sticker] ' + (STICKER_BY_ID.get(m.st)?.[5] || '');
  if (m.img) return '[Ảnh]' + (m.text && m.text !== '[Ảnh]' ? ' ' + m.text : '');
  if (m.voice) return '[Tin nhắn thoại]';
  if (m.file) return '[Tệp] ' + m.file.name;
  return m.text;
}

/** The text a song card carries, for previews and clients without song cards. */
export const songText = (t: string) => '♪ Đã chọn bài: ' + t;

/** Plain-text fallback carried in `text` for clients that don't know the attachment kind. */
export function fallbackText(m: Pick<Message, 'text' | 'st' | 'img' | 'file' | 'voice'>): string {
  if (m.st) return '[Sticker: ' + (STICKER_BY_ID.get(m.st)?.[5] || '') + ']';
  if (m.img && !m.text) return '[Ảnh]';
  if (m.voice) return '[Tin nhắn thoại]';
  if (m.file) return '[Tệp] ' + m.file.name;
  return m.text;
}

/** Can this message still be edited/recalled by its author? */
export const canModify = (m: Message, uid: string, now = Date.now()) =>
  m.uid === uid && !m.deleted && now - m.ts < EDIT_WINDOW_MS;
