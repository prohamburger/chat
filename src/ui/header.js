/** Chat header (room name, online status), people panel and typing line. */
import { isRelayPid, peers, state, typingPeers } from '../state.js';
import { $, el } from '../utils/dom.js';
import { me } from '../core/identity.js';
import { avatar } from './avatar.js';
import { updateTitle } from './badge.js';

export function renderHeader() {
  const meBtn = $('meBtn');
  meBtn.replaceChildren(avatar(me.name || '?', 32));
  meBtn.title = (me.name || '') + ' – bấm để đổi tên';
  const cur = state.current;
  if (!cur) return;
  $('roomName').textContent = cur.name;
  updateTitle();
  $('onlineDot').classList.toggle('off', peers.size === 0);
  $('onlineText').textContent = peers.size === 0
    ? state.netWarn || 'Chỉ có bạn • chờ bạn bè vào'
    : peers.size + 1 + ' người đang online' + ([...peers.keys()].some(isRelayPid) ? ' • qua máy chủ' : '');
  $('onlineText').title = 'Mã phòng: ' + cur.r + ' • máy chủ relay đang nối: ' + (state.bus?.openCount() ?? 0)
    + (typeof RTCPeerConnection === 'undefined' ? ' • trình duyệt không hỗ trợ kết nối trực tiếp' : '');
}

export function renderPeople() {
  const ul = $('peopleList');
  ul.replaceChildren();
  $('peopleTitle').textContent = 'Đang online (' + (peers.size + 1) + ')';
  const list = [{ name: me.name, me: true }, ...[...peers.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'))];
  for (const p of list) {
    const li = el('li');
    const w = el('span', 'avwrap');
    w.appendChild(avatar(p.name, 32));
    w.appendChild(el('span', 'dot'));
    li.appendChild(w);
    const nm = el('span', 'pname', p.name);
    if (p.me) nm.appendChild(el('small', null, ' (Bạn)'));
    li.appendChild(nm);
    ul.appendChild(li);
  }
}

export function renderTyping() {
  const names = [...typingPeers.keys()].map((pid) => peers.get(pid)?.name).filter(Boolean);
  const t = $('typing');
  if (!names.length) t.textContent = '';
  else if (names.length === 1) t.textContent = names[0] + ' đang nhập…';
  else if (names.length === 2) t.textContent = names[0] + ' và ' + names[1] + ' đang nhập…';
  else t.textContent = names.length + ' người đang nhập…';
}
