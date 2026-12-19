/** Room-level actions: create, rename, delete, change my name. */
import { state } from './state.js';
import { $, copyText, toast } from './utils/dom.js';
import { randId } from './utils/text.js';
import { helloPayload, me, setMyName } from './core/identity.js';
import { loadRooms, removeRoom, upsertRoom } from './core/storage.js';
import { defaultRoomName, inviteLink } from './core/rooms.js';
import { enterRoom } from './net/session.js';
import { syncBackgroundRooms } from './net/background.js';
import { ask } from './ui/dialog.js';
import { renderHeader, renderPeople } from './ui/header.js';
import { renderRooms } from './ui/rooms-list.js';
import { updateTitle } from './ui/badge.js';

export function newRoom(askName = true) {
  const r = randId(10), k = randId(16);
  const go = (name) => enterRoom(r, k, name || defaultRoomName(r));
  if (!askName) return go();
  ask({ title: 'Tạo phòng mới', text: 'Đặt tên cho phòng (có thể đổi sau).', placeholder: 'Ví dụ: Hội bạn thân', ok: 'Tạo phòng' })
    .then((name) => { if (name) go(name); });
}

export async function renameRoom() {
  if (!state.current) return;
  const name = await ask({ title: 'Đổi tên phòng', text: 'Tên mới sẽ được gửi cho mọi người đang online.', value: state.current.name });
  if (!name || name === state.current.name) return;
  const at = Date.now();
  state.current = upsertRoom({ r: state.current.r, name, renamedAt: at });
  state.act.sendRName?.({ name, at });
  renderRooms(); renderHeader();
}

export async function changeName(first) {
  const name = await ask({
    title: first ? 'Chào bạn!' : 'Đổi tên hiển thị',
    text: first ? 'Nhập tên hiển thị để bạn bè biết bạn là ai.' : 'Tên mới sẽ hiện cho các tin nhắn tiếp theo.',
    value: me.name,
    placeholder: 'Tên của bạn',
    cancellable: !first,
    ok: first ? 'Bắt đầu' : 'Lưu',
  });
  if (!name) return;
  setMyName(name);
  state.act.sendHello?.(helloPayload());
  renderHeader(); renderPeople();
}

export async function deleteRoom(room) {
  const label = room.name || defaultRoomName(room.r);
  const ok = await ask({
    title: 'Xoá phòng "' + label + '"?',
    text: 'Phòng sẽ biến mất khỏi danh sách của bạn và bạn rời phòng. Người khác vẫn ở lại; muốn vào lại thì cần link mời.',
    ok: 'Xoá',
    input: false,
  });
  if (!ok) return;
  removeRoom(room.r);
  if (state.current?.r === room.r) {
    // Move to another saved room; only make a new one when none is left.
    const next = loadRooms()[0];
    if (next) enterRoom(next.r, next.k, next.name); else newRoom(false);
  } else {
    syncBackgroundRooms(); renderRooms(); updateTitle();
  }
  toast('Đã xoá phòng "' + label + '"');
}

export function bindAppActions() {
  $('newRoomBtn').addEventListener('click', () => newRoom(true));
  $('renameRoomBtn').addEventListener('click', renameRoom);
  $('meBtn').addEventListener('click', () => changeName(false));
  $('copyLinkBtn').addEventListener('click', async () => {
    toast((await copyText(inviteLink(state.current))) ? 'Đã copy link mời – gửi cho bạn bè nhé!' : 'Không copy được link');
  });
}
