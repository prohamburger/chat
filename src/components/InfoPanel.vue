<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { fmtDuration } from '@/lib/text';
import { identity } from '@/services/identity';
import { imgGet } from '@/services/images';
import { useAccountStore, type Person } from '@/stores/account';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import Avatar from './Avatar.vue';
import FileCard from './FileCard.vue';
import FriendPicker from './FriendPicker.vue';
import Icon from './Icon.vue';
import VoicePlayer from './VoicePlayer.vue';
import type { Room } from '@/types';

const app = useAppStore();
const chat = useChatStore();
const account = useAccountStore();
const emit = defineEmits<{ rename: []; invite: []; remove: []; open: [room: Room] }>();
const tab = ref<'img' | 'file' | 'voice'>('img');
const membersOpen = ref(true);

const live = computed(() => chat.messages.filter((m) => !m.deleted));
const images = computed(() => live.value.filter((m) => m.img).reverse());
const files = computed(() => live.value.filter((m) => m.file).reverse());
const voices = computed(() => live.value.filter((m) => m.voice).reverse());

/* ---- accounts in this room (signed in) ---- */
const accounts = ref<Person[]>([]);
const owner = ref<string | null>(null);
const kind = ref('group');
const pickerOpen = ref(false);
const working = ref(false);
async function loadMembers() {
  const room = chat.current;
  accounts.value = []; owner.value = null; kind.value = room?.dm ? 'dm' : 'group';
  if (!room || account.stage !== 'ready') return;
  try {
    const r = await account.roomMembers(room);
    if (chat.current?.r !== room.r) return;
    accounts.value = r.members; owner.value = r.owner; kind.value = r.kind;
  } catch {}
}
watch(() => [chat.current?.r, account.stage, app.infoOpen] as const, loadMembers, { immediate: true });
const myId = computed(() => account.user?.id || '');
const isOwner = computed(() => !!myId.value && owner.value === myId.value);
const isDm = computed(() => kind.value === 'dm' || !!chat.current?.dm);

async function addFriends(people: Person[]) {
  pickerOpen.value = false;
  if (!chat.current || !people.length) return;
  await account.inviteFriends(chat.current, people);
  loadMembers();
}
async function claim() {
  if (!chat.current) return;
  try { await account.claimRoom(chat.current); loadMembers(); } catch (e) { app.toast((e as Error).message); }
}
/** Owner: new key for the room, leaving out removeIds (and everyone who only has the old link). */
async function move(removeIds: string[], who?: string) {
  const room = chat.current;
  if (!room) return;
  const ok = await app.ask({
    title: who ? 'Mời ' + who + ' ra khỏi phòng?' : 'Đổi link mời?',
    text: (who ? who + ' sẽ không đọc được tin nhắn mới. ' : 'Link mời cũ sẽ không vào được phòng nữa. ')
      + 'Phòng chuyển sang khoá mới: thành viên có tài khoản được chuyển theo, khách vào bằng link cần được gửi link mới. Tin nhắn cũ ở lại phòng cũ.',
    ok: who ? 'Mời ra' : 'Đổi link', danger: !!who, input: false,
  });
  if (!ok) return;
  working.value = true;
  try {
    await chat.sendText('🔒 Chủ phòng đã đổi khoá phòng' + (who ? ' (mời ' + who + ' ra khỏi phòng)' : '') + '. Thành viên đã được chuyển sang phòng mới.');
    const moved = await account.moveRoom(room, removeIds);
    if (moved) { emit('open', moved); app.toast(who ? 'Đã mời ' + who + ' ra khỏi phòng' : 'Đã đổi link mời'); }
  } catch (e) { app.toast((e as Error).message); } finally { working.value = false; }
}

/** Everyone we know of in this room: accounts in it, online now, readers and authors. */
const members = computed(() => {
  const map = new Map<string, { uid: string; name: string; online: boolean; me?: boolean; id?: string; owner?: boolean }>();
  map.set(identity.uid, { uid: identity.uid, name: app.myName, online: true, me: true, owner: isOwner.value });
  for (const p of accounts.value) if (!map.has('u_' + p.id)) map.set('u_' + p.id, { uid: 'u_' + p.id, id: p.id, name: p.name, online: false, owner: p.id === owner.value });
  for (const p of chat.people) { const a = map.get(p.uid); map.set(p.uid, { ...a, uid: p.uid, name: p.name, online: true }); }
  for (const s of Object.values(chat.seen)) if (!map.has(s.uid)) map.set(s.uid, { uid: s.uid, name: s.name, online: false });
  for (const m of [...chat.messages].reverse()) if (!map.has(m.uid)) map.set(m.uid, { uid: m.uid, name: m.name, online: false });
  // One tab = one identity, so the same person can appear several times offline: keep one per name.
  const seenNames = new Set([...map.values()].filter((p) => p.online).map((p) => p.name));
  for (const [uid, p] of map) if (!p.online && !p.id) { if (seenNames.has(p.name)) map.delete(uid); else seenNames.add(p.name); }
  return [...map.values()].sort((a, b) => Number(!!b.me) - Number(!!a.me) || Number(b.online) - Number(a.online));
});
const counts = computed(() => ({ img: images.value.length, file: files.value.length, voice: voices.value.length }));
</script>

<template>
  <aside class="info" :class="{ open: app.infoOpen }" aria-label="Thông tin phòng">
    <div class="info-head">
      <span><Icon name="info" :size="18" /> Thông tin phòng</span>
      <button class="icon-btn sm" title="Đóng" aria-label="Đóng" @click="app.toggleInfo(false)"><Icon name="close" :size="18" /></button>
    </div>
    <div class="info-scroll">
      <div class="info-card">
        <Avatar :name="chat.current?.name || ''" :size="64" :initials="2" />
        <h3>{{ chat.current?.name }} <button class="icon-btn sm accent" title="Đổi tên phòng" @click="emit('rename')"><Icon name="edit" :size="16" /></button></h3>
        <p>{{ members.length }} thành viên · {{ chat.onlineCount }} online</p>
        <p v-if="isOwner" class="owner-tag"><Icon name="crown" :size="16" /> Bạn là chủ phòng</p>
      </div>
      <section class="info-sec">
        <h4>Link mời</h4>
        <p class="muted">Ai có link này đều vào được phòng và đọc được tin nhắn. Tin nhắn được mã hoá đầu-cuối: máy chủ không đọc được.</p>
        <button class="invite-row" @click="emit('invite')"><span>Copy link mời</span><Icon name="send" :size="18" /></button>
        <template v-if="account.stage === 'ready' && !isDm">
          <button class="invite-row" data-test="add-friends" @click="pickerOpen = true"><span>Thêm bạn bè vào phòng</span><Icon name="personAdd" :size="18" /></button>
          <button v-if="isOwner" class="invite-row" :disabled="working" data-test="rotate" @click="move([])"><span>Đổi link mời (khoá phòng mới)</span><Icon name="lock" :size="18" /></button>
          <button v-else-if="!owner && accounts.length" class="invite-row" data-test="claim" @click="claim"><span>Nhận quyền chủ phòng</span><Icon name="crown" :size="18" /></button>
        </template>
        <p v-else-if="!account.user" class="muted small-note">Đăng nhập để thêm bạn bè vào phòng mà không cần gửi link.</p>
      </section>
      <FriendPicker :open="pickerOpen" :exclude="accounts.map((p) => p.id)" @close="pickerOpen = false" @pick="addFriends" />
      <section class="info-sec">
        <h4><Icon name="grid" :size="18" /> Đã chia sẻ <small>({{ counts.img + counts.file + counts.voice }})</small></h4>
        <div class="chips">
          <button :class="{ active: tab === 'img' }" @click="tab = 'img'">Ảnh {{ counts.img || '' }}</button>
          <button :class="{ active: tab === 'file' }" @click="tab = 'file'">Tệp {{ counts.file || '' }}</button>
          <button :class="{ active: tab === 'voice' }" @click="tab = 'voice'">Thoại {{ counts.voice || '' }}</button>
        </div>
        <div v-if="tab === 'img'" class="media-grid">
          <template v-for="m in images.slice(0, 12)" :key="m.id">
            <img v-if="imgGet(m.img!.i)" :src="imgGet(m.img!.i)" alt="" @click="app.lightbox = imgGet(m.img!.i)!" />
            <span v-else class="ph" />
          </template>
          <p v-if="!images.length" class="muted">Chưa có ảnh</p>
        </div>
        <div v-else-if="tab === 'file'" class="media-list">
          <FileCard v-for="m in files.slice(0, 20)" :key="m.id" :file="m.file!" />
          <p v-if="!files.length" class="muted">Chưa có tệp</p>
        </div>
        <div v-else class="media-list">
          <div v-for="m in voices.slice(0, 20)" :key="m.id" class="voice-row"><small>{{ m.name }} · {{ fmtDuration(m.voice!.dur) }}</small><VoicePlayer :voice="m.voice!" /></div>
          <p v-if="!voices.length" class="muted">Chưa có tin nhắn thoại</p>
        </div>
      </section>
      <section class="info-sec">
        <button class="sec-toggle" @click="membersOpen = !membersOpen">
          <h4><Icon name="people" :size="18" /> Thành viên <small>({{ members.length }})</small></h4><Icon name="down" :class="{ flip: membersOpen }" />
        </button>
        <ul v-if="membersOpen" class="members" data-test="members">
          <li v-for="p in members" :key="p.uid" :data-member="p.name">
            <Avatar :name="p.name" :uid="p.me ? account.myUid : p.uid" :size="34" :online="p.online" />
            <span class="member-name">{{ p.name }}{{ p.me ? ' (bạn)' : '' }}<Icon v-if="p.owner" name="crown" :size="14" class="crown" /></span>
            <small v-if="!p.online">offline</small>
            <button v-if="isOwner && p.id && !p.me" class="icon-btn sm" title="Mời ra khỏi phòng" data-test="kick" :disabled="working" @click="move([p.id], p.name)"><Icon name="close" :size="16" /></button>
          </li>
        </ul>
      </section>
      <button class="leave" @click="emit('remove')"><Icon name="trash" :size="18" /> {{ isDm ? 'Xoá cuộc trò chuyện' : 'Xoá và rời phòng' }}</button>
    </div>
  </aside>
</template>
