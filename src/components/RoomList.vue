<script setup lang="ts">
import { computed } from 'vue';
import { msgPreview } from '@/lib/message';
import { dayKey, fmtTime } from '@/lib/text';
import { identity } from '@/services/identity';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import type { Room } from '@/types';
import Avatar from './Avatar.vue';
import ColTabs from './ColTabs.vue';
import Icon from './Icon.vue';
import MusicNotes from './MusicNotes.vue';

const app = useAppStore();
const chat = useChatStore();
const emit = defineEmits<{ open: [room: Room]; create: []; remove: [room: Room] }>();

const items = computed(() =>
  app.rooms
    .map((room) => {
      const m = app.previewOf(room.r);
      const isCurrent = chat.current?.r === room.r;
      const last = isCurrent ? chat.messages[chat.messages.length - 1] || m : m;
      // Ordered by the latest message (or when the room was added), never by opening it: clicking keeps its place.
      return { room, last, at: Math.max(last?.ts || 0, room.c || 0), unread: app.unread[room.r] || 0, isCurrent };
    })
    .sort((a, b) => b.at - a.at),
);

function when(ts?: number) {
  if (!ts) return '';
  return dayKey(ts) === dayKey(Date.now()) ? fmtTime(ts) : new Date(ts).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}
function preview(it: (typeof items.value)[number]) {
  const m = it.last;
  if (!m) return 'Chưa có tin nhắn';
  return (m.uid === identity.uid ? 'Bạn' : m.name) + ': ' + msgPreview(m);
}
const typingHere = computed(() => chat.typingNames.length ? chat.typingNames[0] + ' đang soạn tin…' : '');
</script>

<template>
  <aside class="rooms-col" :class="{ open: app.listOpen }">
    <ColTabs />
    <div class="rooms-head">
      <h2>Tin nhắn</h2>
      <button class="round-add" title="Tạo phòng mới" aria-label="Tạo phòng mới" data-test="new-room" @click="emit('create')"><Icon name="plus" /></button>
    </div>
    <ul class="room-list">
      <li v-for="it in items" :key="it.room.r" class="room" :class="{ active: it.isCurrent, unread: it.unread > 0 }" :data-room="it.room.r" @click="emit('open', it.room)">
        <span class="av-wrap"><Avatar :name="it.room.name" :uid="it.room.dm ? 'u_' + it.room.dm : undefined" :size="46" :initials="2" /><MusicNotes :r="it.room.r" /></span>
        <div class="room-main">
          <div class="room-top">
            <span class="room-name">{{ it.room.name }}</span>
            <span class="room-time">{{ when(it.last?.ts) }}</span>
          </div>
          <div class="room-bottom">
            <span v-if="it.isCurrent && typingHere" class="room-prev typing"><i class="dots"><b /><b /><b /></i>{{ typingHere }}</span>
            <span v-else class="room-prev">{{ preview(it) }}</span>
            <span v-if="it.unread" class="badge" data-test="badge">{{ it.unread > 99 ? '99+' : it.unread }}</span>
          </div>
        </div>
        <button class="room-del" title="Xoá phòng" aria-label="Xoá phòng" @click.stop="emit('remove', it.room)"><Icon name="close" :size="16" /></button>
      </li>
    </ul>
  </aside>
</template>
