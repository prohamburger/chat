/** Pure helpers (no DOM). Covered by tests/unit. */

export function randId(n = 10) {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, (x) => a[x % a.length]).join('');
}

/** Coerce to string, drop control characters (except \t \n), cap the length. */
export function clean(s, max) {
  // eslint-disable-next-line no-control-regex
  return String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, max);
}

export function colorFor(name) {
  let h = 0;
  for (const c of String(name)) h = (h * 31 + c.codePointAt(0)) >>> 0;
  const palette = ['#1a73e8', '#d93025', '#188038', '#e37400', '#9334e6', '#c5221f', '#129eaf', '#b06000', '#3949ab', '#d01884', '#00796b', '#5f6368'];
  return palette[h % palette.length];
}

export function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}
export function dayKey(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
}
export function dayLabel(ts, now = new Date()) {
  const y = new Date(now); y.setDate(now.getDate() - 1);
  const k = dayKey(ts);
  if (k === dayKey(now.getTime())) return 'Hôm nay';
  if (k === dayKey(y.getTime())) return 'Hôm qua';
  const d = new Date(ts);
  const opts = { weekday: 'long', day: 'numeric', month: 'long' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('vi-VN', opts);
}

/** A short message made only of emoji is shown large, without a bubble. */
export const isJumboEmoji = (t) =>
  t.length <= 16 && /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f|\s)+$/u.test(t) && /\p{Extended_Pictographic}/u.test(t);

/** Split a string into pieces of at most `size` characters. */
export function chunkString(s, size) {
  const out = [];
  for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size));
  return out;
}

/** Group items so each group's JSON stays under `maxChars` (one oversized item gets a group of its own). */
export function chunkByJsonSize(list, maxChars) {
  const groups = [];
  let cur = [];
  for (const item of list) {
    cur.push(item);
    if (cur.length > 1 && JSON.stringify(cur).length > maxChars) {
      cur.pop();
      groups.push(cur);
      cur = [item];
    }
  }
  if (cur.length) groups.push(cur);
  return groups;
}
