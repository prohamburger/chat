/** The message list of the open room. */
import { GROUP_MS, REACTIONS } from '../config.js';
import { state } from '../state.js';
import { $, copyText, el, svgIcon, toast } from '../utils/dom.js';
import { dayKey, dayLabel, fmtTime, isJumboEmoji } from '../utils/text.js';
import { me } from '../core/identity.js';
import { msgPreview } from '../core/message.js';
import { stickerUrl } from '../features/stickers.js';
import { ensureImage, fillPhoto, imgGet } from '../features/images.js';
import { toggleReact } from '../features/reactions.js';
import { jumpTo, setReply } from '../features/reply.js';
import { avatar } from './avatar.js';
import { renderText } from './rich-text.js';
import { openLightbox } from './lightbox.js';

const ICON_REPLY = 'M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z';
const ICON_COPY = 'M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z';

export function nearBottom() {
  const b = $('messages');
  return b.scrollHeight - b.scrollTop - b.clientHeight < 120;
}

export function renderMessages(scrollToBottom, keepScroll) {
  const box = $('messages');
  const prevTop = box.scrollTop;
  box.replaceChildren();
  const q = state.searchQ.trim();
  const ql = q.toLocaleLowerCase('vi');
  const list = q
    ? state.messages.filter((m) => m.text.toLocaleLowerCase('vi').includes(ql) || m.name.toLocaleLowerCase('vi').includes(ql))
    : state.messages;

  const banner = $('searchBanner');
  banner.classList.toggle('show', !!q);
  banner.textContent = q ? 'Tìm thấy ' + list.length + ' tin nhắn khớp với "' + q + '"' : '';

  if (!list.length) {
    box.appendChild(emptyState(q));
    return;
  }
  let prev = null;
  for (const m of list) {
    if (!prev || dayKey(prev.ts) !== dayKey(m.ts)) {
      box.appendChild(el('div', 'divider', dayLabel(m.ts)));
      prev = null;
    }
    const grouped = !q && prev && prev.uid === m.uid && prev.name === m.name && m.ts - prev.ts < GROUP_MS;
    box.appendChild(messageRow(m, grouped, q));
    prev = m;
  }
  if (scrollToBottom) box.scrollTop = box.scrollHeight;
  else if (keepScroll) box.scrollTop = prevTop;
}

function emptyState(q) {
  const e = el('div', 'empty');
  if (q) e.appendChild(el('b', null, 'Không có kết quả'));
  else {
    e.appendChild(el('b', null, 'Chưa có tin nhắn nào'));
    e.appendChild(document.createTextNode('Bấm "Copy link mời" và gửi cho bạn bè để cùng chat. Tin nhắn được mã hoá đầu-cuối; máy chủ chỉ giữ bản mã và xoá phòng sau 30 ngày không hoạt động.'));
  }
  return e;
}

function messageRow(m, grouped, q) {
  const row = el('div', 'msg' + (grouped && !m.re ? '' : ' first') + (m.uid === me.uid ? ' mine' : ''));
  row.dataset.id = m.id;

  const g = el('div', 'gutter');
  g.appendChild(grouped ? el('div', 'time-mini', fmtTime(m.ts)) : avatar(m.name, 32));
  row.appendChild(g);

  const c = el('div', 'content');
  if (!grouped) {
    const meta = el('div', 'meta');
    meta.appendChild(el('span', 'who', m.name));
    const w = el('span', 'when', fmtTime(m.ts));
    w.title = new Date(m.ts).toLocaleString('vi-VN');
    meta.appendChild(w);
    c.appendChild(meta);
  }
  if (m.re) c.appendChild(quote(m.re));
  c.appendChild(body(m, q));
  const rs = reactionsBar(m);
  if (rs) c.appendChild(rs);
  row.appendChild(c);
  row.appendChild(toolbar(m));
  return row;
}

function quote(re) {
  const qb = el('button', 'quote');
  qb.title = 'Xem tin nhắn gốc';
  qb.appendChild(el('div', 'q-who', '↩ ' + (re.name || 'Ẩn danh')));
  qb.appendChild(el('div', 'q-text', re.text.replace(/\s+/g, ' ')));
  qb.addEventListener('click', () => jumpTo(re.id));
  return qb;
}

function body(m, q) {
  if (m.st) {
    const im = el('img', 'sticker');
    im.src = stickerUrl(m.st);
    im.alt = msgPreview(m);
    return im;
  }
  if (m.img) {
    const ph = el('div', 'photo');
    ph.dataset.img = m.img.i;
    ph.style.aspectRatio = m.img.w + ' / ' + m.img.h;
    ph.style.width = Math.min(320, m.img.w) + 'px';
    const url = imgGet(m.img.i);
    if (url) fillPhoto(ph, url);
    else { ph.appendChild(el('div', 'loading', 'Đang tải ảnh…')); ensureImage(m.img.i); }
    ph.addEventListener('click', () => {
      const u = imgGet(m.img.i);
      if (u) openLightbox(u); else ensureImage(m.img.i, true);
    });
    return ph;
  }
  const tx = el('div', 'text');
  renderText(tx, m.text, q);
  if (!q && !m.re && isJumboEmoji(m.text)) tx.classList.add('jumbo');
  return tx;
}

function reactionsBar(m) {
  const rs = Object.entries(m.reactions || {}).filter(([, a]) => a.length);
  if (!rs.length) return null;
  const rw = el('div', 'reacts');
  for (const [e, a] of rs) {
    const chip = el('button', 'chip' + (a.some((x) => x.u === me.uid) ? ' on' : ''));
    chip.appendChild(el('span', null, e));
    chip.appendChild(el('span', null, String(a.length)));
    chip.title = a.map((x) => x.n || 'Ẩn danh').join(', ');
    chip.addEventListener('click', () => toggleReact(m, e));
    rw.appendChild(chip);
  }
  return rw;
}

function toolbar(m) {
  const tools = el('div', 'tools');
  for (const e of REACTIONS) {
    const b = el('button', null, e);
    b.title = 'Thả ' + e;
    b.addEventListener('click', () => toggleReact(m, e));
    tools.appendChild(b);
  }
  const rp = el('button');
  rp.title = 'Trả lời';
  rp.appendChild(svgIcon(ICON_REPLY));
  rp.addEventListener('click', () => setReply(m));
  tools.appendChild(rp);
  const cp = el('button');
  cp.title = 'Copy';
  cp.appendChild(svgIcon(ICON_COPY));
  cp.addEventListener('click', async () => toast((await copyText(m.text)) ? 'Đã copy tin nhắn' : 'Không copy được'));
  tools.appendChild(cp);
  return tools;
}
