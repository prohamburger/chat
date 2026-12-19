/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck -- data tables, typed through the exports below
/** Stickers: original artwork drawn as SVG, so nothing has to be downloaded. */
// [id, colour, eyes, mouth, extra, caption]
export const STICKERS = [
  ['hi', '#FFD54F', 'dot', 'smile', 'wave', 'Xin chào!'],
  ['thanks', '#FFB74D', 'happy', 'smile', 'hearts', 'Cảm ơn nhé'],
  ['ok', '#81C784', 'wink', 'grin', 'sparkle', 'OK luôn!'],
  ['haha', '#FFD54F', 'happy', 'grin', 'joy', 'Haha'],
  ['love', '#F48FB1', 'heart', 'smile', 'hearts', 'Yêu quá'],
  ['sad', '#90CAF9', 'worried', 'sad', 'tear', 'Buồn ghê'],
  ['angry', '#EF5350', 'angry', 'sad', 'anger', 'Giận rồi!'],
  ['wow', '#CE93D8', 'wide', 'o', 'sparkle', 'Wow!'],
  ['sleep', '#B0BEC5', 'sleep', 'flat', 'zzz', 'Buồn ngủ'],
  ['cool', '#4FC3F7', 'cool', 'smile', 'sparkle', 'Đỉnh!'],
  ['sorry', '#FFE082', 'worried', 'flat', 'sweat', 'Xin lỗi…'],
  ['bye', '#A5D6A7', 'happy', 'smile', 'wave', 'Tạm biệt'],
  ['hungry', '#FFCC80', 'dot', 'tongue', 'none', 'Đói quá'],
  ['what', '#80CBC4', 'dot', 'flat', 'question', 'Hả??'],
  ['yes', '#AED581', 'happy', 'grin', 'check', 'Chuẩn!'],
  ['fight', '#FF8A65', 'dot', 'grin', 'fire', 'Cố lên!'],
];
export type Sticker = [id: string, color: string, eyes: string, mouth: string, extra: string, caption: string];
export const STICKER_BY_ID: Map<string, Sticker> = new Map(STICKERS.map((s) => [s[0], s]));
const stickerCache = new Map();
export function stickerUrl(id: string): string {
  if (!stickerCache.has(id)) {
    const s = STICKER_BY_ID.get(id);
    stickerCache.set(id, s ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(stickerSvg(s)) : '');
  }
  return stickerCache.get(id);
}
export function stickerSvg([, color, eyes, mouth, extra, cap]) {
  const ink = '#3b2a20';
  const line = (d, w = 5, c = ink) => `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  const heart = (x, y, s, c = '#e53935') => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 4C0-2-9-2-9 4c0 5 9 9 9 12 0-3 9-7 9-12 0-6-9-6-9 0z" fill="${c}"/>`;
  const spark = (x, y, s, c = '#FFC107') => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-9Q1.5-1.5 9 0 1.5 1.5 0 9-1.5 1.5-9 0-1.5-1.5 0-9z" fill="${c}"/>`;
  const drop = (x, y, s, c = '#4FC3F7') => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-8C3-3 6 0 6 4a6 6 0 0 1-12 0c0-4 3-7 6-12z" fill="${c}"/>`;
  const dots = `<circle cx="60" cy="68" r="6.5" fill="${ink}"/><circle cx="100" cy="68" r="6.5" fill="${ink}"/><circle cx="62" cy="65.5" r="2" fill="#fff"/><circle cx="102" cy="65.5" r="2" fill="#fff"/>`;
  const E = {
    dot: dots,
    happy: line('M51 71Q60 60 69 71M91 71Q100 60 109 71'),
    wink: `<circle cx="60" cy="68" r="6.5" fill="${ink}"/><circle cx="62" cy="65.5" r="2" fill="#fff"/>` + line('M91 71Q100 62 109 71'),
    heart: heart(60, 62, 1.15) + heart(100, 62, 1.15),
    wide: `<circle cx="60" cy="66" r="12" fill="#fff" stroke="${ink}" stroke-width="3"/><circle cx="100" cy="66" r="12" fill="#fff" stroke="${ink}" stroke-width="3"/><circle cx="60" cy="67" r="6" fill="${ink}"/><circle cx="100" cy="67" r="6" fill="${ink}"/>`,
    sleep: line('M51 69Q60 76 69 69M91 69Q100 76 109 69'),
    angry: dots + line('M47 53L69 62M113 53L91 62', 5),
    worried: dots + line('M49 58L67 52M111 58L93 52', 4),
    cool: `<path d="M42 59H118" stroke="${ink}" stroke-width="4"/><rect x="45" y="58" width="30" height="17" rx="7" fill="${ink}"/><rect x="85" y="58" width="30" height="17" rx="7" fill="${ink}"/>` + line('M51 63l6 0M91 63l6 0', 2.5, '#fff'),
  };
  const M = {
    smile: line('M64 90Q80 105 96 90'),
    grin: `<path d="M61 88H99Q97 110 80 110T61 88z" fill="${ink}"/><path d="M68 101Q80 111 92 101Q87 107 80 107T68 101z" fill="#ff7a8a"/>`,
    o: `<ellipse cx="80" cy="98" rx="8" ry="10" fill="${ink}"/>`,
    sad: line('M66 103Q80 90 94 103'),
    flat: line('M68 98H92'),
    tongue: line('M64 92Q80 104 96 92') + `<path d="M73 97Q80 116 87 97z" fill="#ff7a8a" stroke="${ink}" stroke-width="2.5"/>`,
  };
  const X = {
    none: '',
    wave: `<g transform="rotate(-18 134 74)"><ellipse cx="134" cy="74" rx="13" ry="15" fill="${color}" stroke="#0000002a" stroke-width="3"/></g>` + line('M148 50q7 7 4 15M154 42q10 10 6 22', 3.5),
    hearts: heart(132, 30, 1.3) + heart(30, 40, 0.9, '#ec407a') + heart(140, 58, 0.7, '#ec407a'),
    sparkle: spark(134, 32, 1.4) + spark(26, 44, 0.9, '#fff59d') + spark(144, 62, 0.7),
    joy: drop(44, 72, 1.2) + drop(116, 72, 1.2),
    tear: drop(102, 84, 1.3),
    sweat: drop(122, 38, 1.5),
    anger: line('M118 26q7 6 0 13M134 26q-7 6 0 13M116 28q9 7 18 0M116 39q9-7 18 0', 3.5, '#c62828'),
    zzz: `<text x="118" y="40" font-family="Arial, sans-serif" font-weight="900" fill="${ink}" font-size="20">Z</text><text x="136" y="26" font-family="Arial, sans-serif" font-weight="900" fill="${ink}" font-size="14">z</text>`,
    question: `<text x="122" y="46" font-family="Arial, sans-serif" font-weight="900" fill="${ink}" font-size="34">?</text>`,
    check: `<circle cx="130" cy="34" r="15" fill="#43a047"/>` + line('M123 34l5 5 9-10', 4, '#fff'),
    fire: `<path d="M132 52c-12 0-18-9-14-19 2 5 6 6 6 6-3-11 6-19 11-21-1 6 3 9 6 13 4 6 3 21-9 21z" fill="#ff7043"/><path d="M132 52c-5 0-8-4-6-9 2 2 4 2 4 2-1-5 3-8 5-9 0 3 2 4 3 6 2 4 0 10-6 10z" fill="#ffd54f"/>`,
  };
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">`
    + `<ellipse cx="80" cy="130" rx="40" ry="6" fill="#000" opacity=".12"/>`
    + `<circle cx="80" cy="72" r="54" fill="${color}" stroke="#0000002a" stroke-width="3"/>`
    + `<ellipse cx="60" cy="40" rx="15" ry="8" fill="#fff" opacity=".45" transform="rotate(-25 60 40)"/>`
    + `<ellipse cx="44" cy="86" rx="9" ry="5.5" fill="#ff6f91" opacity=".35"/><ellipse cx="116" cy="86" rx="9" ry="5.5" fill="#ff6f91" opacity=".35"/>`
    + (E[eyes] || dots) + (M[mouth] || '') + (X[extra] || '')
    + `<text x="80" y="153" text-anchor="middle" font-family="system-ui, 'Segoe UI', Roboto, Arial, sans-serif" font-size="19" font-weight="800" fill="${ink}" stroke="#fff" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${esc(cap)}</text>`
    + `</svg>`;
}
