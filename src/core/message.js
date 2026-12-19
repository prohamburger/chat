import { REACTIONS } from '../config.js';
import { clean } from '../utils/text.js';
import { STICKER_BY_ID } from '../features/stickers.js';

/** Validate and normalise a message received from the network. */
export function sanitizeMsg(m, now = Date.now()) {
  if (!m || typeof m !== 'object') return null;
  const id = clean(m.id, 40), text = clean(m.text, 4000);
  if (!id || !text.trim()) return null;
  let ts = Number(m.ts);
  if (!Number.isFinite(ts)) ts = now;
  ts = Math.min(ts, now + 60000);
  const reactions = {};
  if (m.reactions && typeof m.reactions === 'object') {
    for (const e of REACTIONS) {
      if (Array.isArray(m.reactions[e])) {
        reactions[e] = m.reactions[e].filter((x) => x && typeof x.u === 'string').slice(0, 200)
          .map((x) => ({ u: clean(x.u, 40), n: clean(x.n, 40) }));
      }
    }
  }
  const out = { id, uid: clean(m.uid, 40), name: clean(m.name, 40) || 'Ẩn danh', text, ts, reactions };
  // Sticker / image messages also carry a plain-text fallback for older clients.
  const st = clean(m.st, 20);
  if (st && STICKER_BY_ID.has(st)) out.st = st;
  if (m.img && typeof m.img === 'object' && clean(m.img.i, 40)) {
    const dim = (v) => Math.max(1, Math.min(4096, Math.round(Number(v)) || 1));
    out.img = { i: clean(m.img.i, 40), w: dim(m.img.w), h: dim(m.img.h) };
  }
  if (m.re && typeof m.re === 'object' && clean(m.re.id, 40)) {
    out.re = { id: clean(m.re.id, 40), name: clean(m.re.name, 40) || 'Ẩn danh', text: clean(m.re.text, 200) };
  }
  return out;
}

/** One-line text for a message: reply quotes, previews. */
export function msgPreview(m) {
  if (m.st) return '[Sticker] ' + (STICKER_BY_ID.get(m.st)?.[5] || '');
  if (m.img) return '[Ảnh]' + (m.text && m.text !== '[Ảnh]' ? ' ' + m.text : '');
  return m.text;
}

/** Plain-text fallback shown by clients that don't know stickers/images. */
export function fallbackText(m) {
  if (m.st) return '[Sticker: ' + (STICKER_BY_ID.get(m.st)?.[5] || '') + ']';
  if (m.img && !m.text) return '[Ảnh]';
  return m.text;
}
