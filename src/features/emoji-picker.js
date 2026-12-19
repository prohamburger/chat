/** Emoji / sticker picker above the composer. */
import { $, el } from '../utils/dom.js';
import { EMOJI_SETS } from './emoji-data.js';
import { STICKERS, stickerUrl } from './stickers.js';
import { autosize, sendSticker, updateSendBtn } from '../ui/composer.js';

const RECENT_KEY = 'cn_recent_emoji';
const loadRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
const pushRecent = (e) => localStorage.setItem(RECENT_KEY, JSON.stringify([e, ...loadRecent().filter((x) => x !== e)].slice(0, 32)));

let mode = null; // 'emoji' | 'sticker' | null
let tab = 0;

export const isPickerOpen = () => mode !== null;

export function openPicker(m) {
  if (mode === m) return closePicker();
  mode = m;
  $('picker').hidden = false;
  $('emojiBtn').classList.toggle('on', m === 'emoji');
  $('stickerBtn').classList.toggle('on', m === 'sticker');
  tab = m === 'emoji' && loadRecent().length ? 0 : 1;
  render();
}

export function closePicker() {
  mode = null;
  $('picker').hidden = true;
  $('emojiBtn').classList.remove('on');
  $('stickerBtn').classList.remove('on');
}

function render() {
  const tabs = $('pickerTabs'), grid = $('pickerGrid');
  tabs.replaceChildren();
  grid.replaceChildren();
  if (mode === 'sticker') {
    tabs.appendChild(el('button', 'on', '🙂')).title = 'Sticker';
    grid.className = 'grid stickers';
    for (const s of STICKERS) {
      const b = el('button'); b.title = s[5];
      const im = el('img'); im.src = stickerUrl(s[0]); im.alt = s[5];
      b.appendChild(im);
      b.addEventListener('click', () => { closePicker(); sendSticker(s[0]); });
      grid.appendChild(b);
    }
    return;
  }
  grid.className = 'grid';
  const sets = [{ icon: '🕘', label: 'Dùng gần đây', list: loadRecent() }, ...EMOJI_SETS];
  sets.forEach((s, i) => {
    const b = el('button', i === tab ? 'on' : '', s.icon); b.title = s.label;
    b.addEventListener('click', () => { tab = i; render(); });
    tabs.appendChild(b);
  });
  const list = sets[tab].list;
  if (!list.length) grid.appendChild(el('div', 'none', 'Chưa dùng emoji nào'));
  for (const e of list) {
    const b = el('button', null, e);
    b.addEventListener('click', () => insertEmoji(e));
    grid.appendChild(b);
  }
}

function insertEmoji(e) {
  const inp = $('input');
  const s = inp.selectionStart ?? inp.value.length, t = inp.selectionEnd ?? s;
  inp.setRangeText(e, s, t, 'end');
  pushRecent(e);
  autosize(); updateSendBtn(); inp.focus();
}
