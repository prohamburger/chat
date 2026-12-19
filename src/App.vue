<script setup lang="ts">
import { computed, onMounted, ref, watch, watchEffect } from 'vue';
import { inviteLink, parseHash } from '@/lib/rooms';
import { randId } from '@/lib/text';
import { setFaviconBadge } from '@/services/favicon';
import { identity, initIdentity } from '@/services/identity';
import { registerServiceWorker, shareRoomsWithWorker } from '@/services/push';
import { useAppStore } from '@/stores/app';
import { isViewing, useChatStore } from '@/stores/chat';
import type { Room } from '@/types';
import AppDialog from './components/AppDialog.vue';
import ChatComposer from './components/ChatComposer.vue';
import ChatHeader from './components/ChatHeader.vue';
import InfoPanel from './components/InfoPanel.vue';
import LightBox from './components/LightBox.vue';
import MessageList from './components/MessageList.vue';
import NavRail from './components/NavRail.vue';
import RoomList from './components/RoomList.vue';
import ToastBar from './components/ToastBar.vue';
import TopBar from './components/TopBar.vue';

const app = useAppStore();
const chat = useChatStore();
const dragging = ref(false);

/* ---- rooms ---- */
function openRoom(room: Pick<Room, 'r' | 'k'> & { name?: string }) {
  if (chat.current?.r === room.r) { app.listOpen = false; return; }
  chat.enterRoom(room.r, room.k, room.name);
}
async function createRoom() {
  const name = await app.ask({ title: 'Tạo phòng mới', placeholder: 'Tên phòng', ok: 'Tạo phòng', value: '' });
  if (name === null) return;
  openRoom({ r: randId(10), k: randId(16), name: name || undefined });
  copyInvite(true);
}
async function removeRoom(room: Room) {
  const ok = await app.ask({ title: 'Xoá phòng "' + room.name + '"?', text: 'Phòng sẽ bị xoá khỏi danh sách của bạn. Bạn có thể vào lại nếu còn link mời.', ok: 'Xoá', danger: true, input: false });
  if (!ok) return;
  app.unsubscribeRoom(room.r);
  const wasCurrent = chat.current?.r === room.r;
  if (wasCurrent) chat.bus?.setPush(null);
  app.removeRoom(room.r);
  if (wasCurrent) {
    chat.leave();
    chat.current = null;
    const next = app.rooms[0];
    if (next) openRoom(next);
    else { history.replaceState(null, '', location.pathname); app.listOpen = true; }
  }
  app.toast('Đã xoá phòng');
}
async function renameRoom() {
  if (!chat.current) return;
  const name = await app.ask({ title: 'Đổi tên phòng', value: chat.current.name, ok: 'Lưu' });
  if (name) chat.rename(name);
}
async function renameMe() {
  const name = await app.ask({ title: 'Tên hiển thị', text: 'Mọi người trong phòng sẽ thấy tên này.', value: app.myName, ok: 'Lưu' });
  if (!name || name === app.myName) return;
  app.setMyName(name);
  chat.announceName();
}
function copyInvite(quiet = false) {
  if (!chat.current) return;
  const link = inviteLink(chat.current, location.origin + location.pathname);
  const done = () => app.toast(quiet ? 'Đã tạo phòng – link mời đã được chép' : 'Đã chép link mời');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(done, () => app.ask({ title: 'Link mời', value: link, ok: 'Đóng' }));
  else app.ask({ title: 'Link mời', value: link, ok: 'Đóng' });
}

function fromHash() {
  const h = parseHash(location.hash);
  if (h) { openRoom({ r: h.r, k: h.k, name: h.n || undefined }); return true; }
  return false;
}

/* ---- drop files anywhere on the chat ---- */
let dragDepth = 0;
function onDragEnter(e: DragEvent) { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; dragging.value = true; } }
function onDragLeave() { if (--dragDepth <= 0) { dragDepth = 0; dragging.value = false; } }
function onDrop(e: DragEvent) {
  dragDepth = 0;
  dragging.value = false;
  const files = [...(e.dataTransfer?.files || [])];
  if (files.length) chat.sendAttachments(files);
}

/* ---- unread: tab title and icon ---- */
const totalUnread = computed(() => Object.values(app.unread).reduce((a, b) => a + b, 0) + chat.unreadHere);
watchEffect(() => {
  const n = totalUnread.value;
  document.title = (n ? '(' + (n > 99 ? '99+' : n) + ') ' : '') + (chat.current ? chat.current.name + ' · ' : '') + 'Chat nhanh';
  setFaviconBadge(n);
  (navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }).setAppBadge?.(n).catch(() => {});
});
watch(() => app.rooms, (r) => shareRoomsWithWorker(r), { deep: true });

onMounted(async () => {
  initIdentity(() => { if (chat.current) chat.enterRoom(chat.current.r, chat.current.k); });
  if (!app.myName) {
    const name = await app.ask({ title: 'Chào bạn 👋', text: 'Nhập tên hiển thị để mọi người biết bạn là ai.', placeholder: 'Tên của bạn', ok: 'Vào chat', cancellable: false });
    app.setMyName(name || 'Khách ' + identity.uid.slice(0, 4));
  }
  if (!fromHash()) {
    const last = [...app.rooms].sort((a, b) => (b.t || 0) - (a.t || 0))[0];
    if (last) openRoom(last);
    else openRoom({ r: randId(10), k: randId(16), name: undefined });
  }
  addEventListener('hashchange', fromHash);
  addEventListener('storage', (e) => { if (e.key === 'cn_rooms' || e.key === 'cn_unread') app.reloadFromStorage(); });
  const back = () => { if (isViewing()) chat.clearUnreadHere(); };
  addEventListener('focus', back);
  document.addEventListener('visibilitychange', back);
  addEventListener('pagehide', () => chat.sayBye());
  await registerServiceWorker();
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.type === 'open' && typeof e.data.url === 'string') location.hash = new URL(e.data.url, location.origin).hash;
  });
  shareRoomsWithWorker(app.rooms);
  app.initPush(() => chat.bus);
});

// Re-introduce under the new name; refresh background sockets when the list changes.
watch(() => app.rooms.map((x) => x.r).join(), () => { if (chat.current) app.syncBackground(chat.current.r); });
</script>

<template>
  <div class="app" :class="{ 'list-open': app.listOpen, 'info-open': app.infoOpen }">
    <TopBar @rename="renameMe" />
    <div class="shell">
      <NavRail />
      <RoomList @open="openRoom" @create="createRoom" @remove="removeRoom" />
      <main v-if="chat.current" class="chat" :class="{ dragging }" @dragenter.prevent="onDragEnter" @dragover.prevent @dragleave="onDragLeave" @drop.prevent="onDrop">
        <ChatHeader @invite="copyInvite()" @rename="renameRoom" />
        <MessageList />
        <ChatComposer />
        <div class="drop-hint">Thả ảnh hoặc tệp vào đây để gửi</div>
      </main>
      <main v-else class="chat empty-chat"><p>Chọn một phòng hoặc tạo phòng mới</p></main>
      <InfoPanel v-if="chat.current" @rename="renameRoom" @invite="copyInvite()" @remove="chat.current && removeRoom(chat.current)" />
      <div class="scrim" @click="app.toggleInfo(false)" />
    </div>
    <AppDialog />
    <ToastBar />
    <LightBox />
  </div>
</template>
