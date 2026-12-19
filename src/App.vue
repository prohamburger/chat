<script setup lang="ts">
import { computed, onMounted, ref, watch, watchEffect } from 'vue';
import { inviteLink, joinLink, parseHash, parseJoin } from '@/lib/rooms';
import { deriveRoom } from '@/lib/room-crypto';
import { api, ApiError } from '@/services/api';
import { useJoinStore } from '@/stores/join';
import { randId } from '@/lib/text';
import { setFaviconBadge } from '@/services/favicon';
import { identity, initIdentity } from '@/services/identity';
import { registerServiceWorker, shareRoomsWithWorker } from '@/services/push';
import { useAccountStore } from '@/stores/account';
import { useAppStore } from '@/stores/app';
import { isViewing, useChatStore } from '@/stores/chat';
import type { Room } from '@/types';
import AccountDialog from './components/AccountDialog.vue';
import AppDialog from './components/AppDialog.vue';
import ChatComposer from './components/ChatComposer.vue';
import ChatHeader from './components/ChatHeader.vue';
import FriendsPanel from './components/FriendsPanel.vue';
import InfoPanel from './components/InfoPanel.vue';
import KeysDialog from './components/KeysDialog.vue';
import LightBox from './components/LightBox.vue';
import MusicBackdrop from './components/MusicBackdrop.vue';
import MusicPlayer from './components/MusicPlayer.vue';
import LoginDialog from './components/LoginDialog.vue';
import MessageList from './components/MessageList.vue';
import NavRail from './components/NavRail.vue';
import RoomList from './components/RoomList.vue';
import SheetLayout from './components/SheetLayout.vue';
import CodeLayout from './components/CodeLayout.vue';
import ProjectLayout from './components/ProjectLayout.vue';
import ToastBar from './components/ToastBar.vue';
import TopBar from './components/TopBar.vue';

const app = useAppStore();
const chat = useChatStore();
const account = useAccountStore();
const join = useJoinStore();
const dragging = ref(false);

/* ---- rooms ---- */
function openRoom(room: Pick<Room, 'r' | 'k'> & { name?: string }) {
  if (chat.current?.r === room.r) { app.listOpen = false; return; }
  chat.enterRoom(room.r, room.k, room.name);
}
async function createRoom() {
  const name = await app.ask({ title: 'Tạo phòng mới', placeholder: 'Tên phòng', ok: 'Tạo phòng', value: '' });
  if (name === null) return;
  const r = randId(10);
  account.markCreated(r); // signed in: I own it
  openRoom({ r, k: randId(16), name: name || undefined });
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
async function copyInvite(quiet = false) {
  const room = chat.current;
  if (!room) return;
  if (room.dm) return app.toast('Chat riêng chỉ có hai người, không có link mời');
  const linkP = makeInviteLink(room);
  linkP.catch(() => {});
  try {
    // Start the copy inside the click (browsers allow the clipboard only then); the link arrives a moment later.
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': linkP.then((l) => new Blob([l], { type: 'text/plain' })) })]);
    } else await navigator.clipboard.writeText(await linkP);
    app.toast(quiet ? 'Đã tạo phòng – link mời đã được chép' : 'Đã chép link mời');
  } catch {
    let link: string;
    try { link = await linkP; } catch (e) { return app.toast((e as Error).message); }
    if (quiet) app.toast('Đã tạo phòng – bấm "Copy link mời" để mời bạn bè');
    else app.ask({ title: 'Link mời', value: link, ok: 'Đóng' });
  }
}
async function makeInviteLink(room: Room): Promise<string> {
  const base = location.origin + location.pathname;
  try {
    if (account.stage === 'ready') await account.roomMembers(room); // the server must know the room (and its owner) first
    const { id } = await api<{ id: string | null }>('/joinlink', 'POST', { topic: (await deriveRoom(room.r, room.k)).topic });
    if (id) return joinLink(id, room.name, base);
  } catch (e) { if (e instanceof ApiError && e.status === 403) throw e; }
  // A room without an owner (made without an account) has nobody to approve: the link carries the key.
  return inviteLink(room, base);
}

function fromHash() {
  const h = parseHash(location.hash);
  if (h) { openRoom({ r: h.r, k: h.k, name: h.n || undefined }); return true; }
  const j = parseJoin(location.hash);
  if (j) { history.replaceState(null, '', location.pathname); join.request(j.j, j.n); return false; }
  // The address bar shows only the room id (no key): a copied address is not an invite.
  const known = app.rooms.find((x) => x.r === new URLSearchParams(location.hash.slice(1)).get('r'));
  if (known) { openRoom(known); return true; }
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
  const reenter = () => { if (chat.current) chat.enterRoom(chat.current.r, chat.current.k); };
  initIdentity();
  // Signed in: become the account's identity and bring its rooms before opening one.
  account.setIdentityChangeHandler(reenter);
  account.setMovedHandler((from, to) => { if (chat.current?.r === from) openRoom(to); });
  await account.init();
  const flash = sessionStorage.getItem('cn_flash');
  if (flash) { sessionStorage.removeItem('cn_flash'); app.toast(flash); }
  if (!app.myName && !account.user) {
    // First visit: sign in with Google, or go on as a guest with just a name.
    account.loginOpen = 'welcome';
    await new Promise<void>((done) => { const stop = watch(() => account.loginOpen, (v) => { if (!v) { stop(); done(); } }); });
    if (!app.myName) app.setMyName('Khách ' + identity.uid.slice(0, 4));
  }
  if (!fromHash()) {
    const last = [...app.rooms].sort((a, b) => (b.t || 0) - (a.t || 0))[0];
    if (last) openRoom(last);
    else { const r = randId(10); account.markCreated(r); openRoom({ r, k: randId(16), name: undefined }); }
  }
  addEventListener('hashchange', fromHash);
  // Approved (or moved to a new key): open the room, unless I am busy in another one.
  join.start((from, to) => { if (!chat.current || chat.current.r === from || !from) openRoom(to); });
  addEventListener('storage', (e) => {
    if (e.key === 'cn_rooms' || e.key === 'cn_unread') app.reloadFromStorage();
    // Same person in another tab changed their name.
    if (e.key === 'cn_name' && e.newValue && e.newValue !== app.myName) { app.myName = e.newValue; chat.announceName(); }
  });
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
  <SheetLayout v-if="app.skin === 'sheet'" @open="openRoom" @create="createRoom" @remove="removeRoom" @rename="renameRoom" @rename-me="renameMe" @invite="copyInvite()" />
  <CodeLayout v-else-if="app.skin === 'code'" @open="openRoom" @create="createRoom" @remove="removeRoom" @rename="renameRoom" @rename-me="renameMe" @invite="copyInvite()" />
  <ProjectLayout v-else-if="app.skin === 'jira'" @open="openRoom" @create="createRoom" @remove="removeRoom" @rename="renameRoom" @rename-me="renameMe" @invite="copyInvite()" />
  <div v-else class="app" :class="{ 'list-open': app.listOpen, 'info-open': app.infoOpen }">
    <TopBar @rename="renameMe" />
    <div class="shell">
      <NavRail />
      <RoomList v-if="app.view === 'chats'" @open="openRoom" @create="createRoom" @remove="removeRoom" />
      <FriendsPanel v-else @open="openRoom" />
      <main v-if="chat.current" class="chat" :class="{ dragging }" @dragenter.prevent="onDragEnter" @dragover.prevent @dragleave="onDragLeave" @drop.prevent="onDrop">
        <MusicBackdrop />
        <ChatHeader @invite="copyInvite()" @rename="renameRoom" />
        <MessageList />
        <ChatComposer />
        <div class="drop-hint">Thả ảnh hoặc tệp vào đây để gửi</div>
      </main>
      <main v-else class="chat empty-chat"><p>Chọn một phòng hoặc tạo phòng mới</p></main>
      <InfoPanel v-if="chat.current" @rename="renameRoom" @invite="copyInvite()" @remove="chat.current && removeRoom(chat.current)" @open="openRoom" />
      <div class="scrim" @click="app.toggleInfo(false)" />
    </div>
  </div>
  <LoginDialog />
  <KeysDialog />
  <AccountDialog />
  <AppDialog />
  <MusicPlayer />
  <ToastBar />
  <LightBox />
</template>
