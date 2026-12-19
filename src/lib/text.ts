/** Pure text helpers (no DOM). Covered by tests/unit. */

export function randId(n = 10): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, (x) => a[x % a.length]).join('');
}

/** Coerce to string, drop control characters (except \t \n), cap the length. */
export function clean(s: unknown, max: number): string {
  // eslint-disable-next-line no-control-regex
  return String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, max);
}

const PALETTE = ['#1a73e8', '#d93025', '#188038', '#e37400', '#9334e6', '#c5221f', '#129eaf', '#b06000', '#3949ab', '#d01884', '#00796b', '#5f6368'];
export function colorFor(name: string): string {
  let h = 0;
  for (const c of String(name)) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export const fmtTime = (ts: number) => new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

export function dayKey(ts: number): string {
  const d = new Date(ts);
  return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
}

export function dayLabel(ts: number, now = new Date()): string {
  const y = new Date(now); y.setDate(now.getDate() - 1);
  const k = dayKey(ts);
  if (k === dayKey(now.getTime())) return 'Hôm nay';
  if (k === dayKey(y.getTime())) return 'Hôm qua';
  const d = new Date(ts);
  const opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('vi-VN', opts);
}

/** A short message made only of emoji is shown large, without a bubble. */
export const isJumboEmoji = (t: string) =>
  t.length <= 16 && /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f|\s)+$/u.test(t) && /\p{Extended_Pictographic}/u.test(t);

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

export type TextPart = { t: string; href?: string; mark?: boolean };

const URL_RE = /\b((?:https?:\/\/|www\.)[^\s<>"']+)/gi;

/** Split text into plain / link pieces, and mark matches of a search query. */
export function textParts(text: string, query = ''): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    let url = m[0];
    const trail = url.match(/[.,!?;:)\]]+$/);
    if (trail) url = url.slice(0, -trail[0].length);
    const at = m.index ?? 0;
    if (at > last) parts.push({ t: text.slice(last, at) });
    let href: string | undefined;
    try {
      const u = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url);
      if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href;
    } catch {}
    parts.push({ t: url, href });
    last = at + url.length;
  }
  if (last < text.length) parts.push({ t: text.slice(last) });
  if (!query) return parts;
  // Split every piece further around the query matches.
  const ql = query.toLocaleLowerCase('vi');
  return parts.flatMap((p) => {
    const out: TextPart[] = [];
    const lower = p.t.toLocaleLowerCase('vi');
    let i = 0, j: number;
    while ((j = lower.indexOf(ql, i)) !== -1) {
      if (j > i) out.push({ ...p, t: p.t.slice(i, j) });
      out.push({ ...p, t: p.t.slice(j, j + query.length), mark: true });
      i = j + query.length;
    }
    if (i < p.t.length) out.push({ ...p, t: p.t.slice(i) });
    return out;
  });
}
