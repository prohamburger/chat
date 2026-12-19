<script setup lang="ts">
import { computed, ref } from 'vue';
import { fmtDuration } from '@/lib/text';
import { identity } from '@/services/identity';
import { imgGet } from '@/services/images';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import Avatar from './Avatar.vue';
import FileCard from './FileCard.vue';
import Icon from './Icon.vue';
import VoicePlayer from './VoicePlayer.vue';

const app = useAppStore();
const chat = useChatStore();
const emit = defineEmits<{ rename: []; invite: []; remove: [] }>();
const tab = ref<'img' | 'file' | 'voice'>('img');
const membersOpen = ref(true);

const live = computed(() => chat.messages.filter((m) => !m.deleted));
const images = computed(() => live.value.filter((m) => m.img).reverse());
const files = computed(() => live.value.filter((m) => m.file).reverse());
const voices = computed(() => live.value.filter((m) => m.voice).reverse());

/** Everyone we know of in this room: online now, readers and authors. */
const members = computed(() => {
  const map = new Map<string, { uid: string; name: string; online: boolean; me?: boolean }>();
  map.set(identity.uid, { uid: identity.uid, name: app.myName, online: true, me: true });
  for (const p of chat.people) map.set(p.uid, { uid: p.uid, name: p.name, online: true });
  for (const s of Object.values(chat.seen)) if (!map.has(s.uid)) map.set(s.uid, { uid: s.uid, name: s.name, online: false });
  for (const m of [...chat.messages].reverse()) if (!map.has(m.uid)) map.set(m.uid, { uid: m.uid, name: m.name, online: false });
  // One tab = one identity, so the same person can appear several times offline: keep one per name.
  const seenNames = new Set([...map.values()].filter((p) => p.online).map((p) => p.name));
  for (const [uid, p] of map) if (!p.online) { if (seenNames.has(p.name)) map.delete(uid); else seenNames.add(p.name); }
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
      </div>
      <section class="info-sec">
        <h4>Link mời</h4>
        <p class="muted">Ai có link này đều vào được phòng và đọc được tin nhắn. Tin nhắn được mã hoá đầu-cuối: máy chủ không đọc được.</p>
        <button class="invite-row" @click="emit('invite')"><span>Copy link mời</span><Icon name="send" :size="18" /></button>
      </section>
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
          <li v-for="p in members" :key="p.uid"><Avatar :name="p.name" :size="34" :online="p.online" /><span class="member-name">{{ p.name }}{{ p.me ? ' (bạn)' : '' }}</span><small v-if="!p.online">offline</small></li>
        </ul>
      </section>
      <button class="leave" @click="emit('remove')"><Icon name="trash" :size="18" /> Xoá và rời phòng</button>
    </div>
  </aside>
</template>
