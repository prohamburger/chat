import { state } from '../state.js';
import { $, el, svgIcon } from '../utils/dom.js';
import { loadRooms, loadUnread } from '../core/storage.js';
import { defaultRoomName } from '../core/rooms.js';
import { avatar } from './avatar.js';
import { closeSideMobile } from './layout.js';
import { deleteRoom } from '../app.js';
import { enterRoom } from '../net/session.js';

const CLOSE_ICON = 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z';

export function renderRooms() {
  const ul = $('rooms');
  ul.replaceChildren();
  const unread = loadUnread();
  for (const r of loadRooms()) {
    const li = el('li');
    const isCur = state.current?.r === r.r;
    if (isCur) li.classList.add('active');
    li.appendChild(avatar(r.name || r.r, 24));
    li.appendChild(el('span', 'name', r.name || defaultRoomName(r.r)));
    const cnt = isCur ? 0 : unread[r.r] || 0;
    if (cnt) {
      li.classList.add('unread');
      const b = el('span', 'count', cnt > 99 ? '99+' : String(cnt));
      b.title = cnt + ' tin nhắn mới';
      li.appendChild(b);
    }
    const rm = el('button', 'icon-btn rm');
    rm.title = 'Xoá khỏi danh sách';
    rm.appendChild(svgIcon(CLOSE_ICON));
    rm.addEventListener('click', (ev) => { ev.stopPropagation(); deleteRoom(r); });
    li.appendChild(rm);
    li.addEventListener('click', () => { if (!isCur) enterRoom(r.r, r.k, r.name); else closeSideMobile(); });
    ul.appendChild(li);
  }
}
