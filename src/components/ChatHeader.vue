<script setup lang="ts">
import { computed } from 'vue';
import { useAccountStore } from '@/stores/account';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import Avatar from './Avatar.vue';
import Icon from './Icon.vue';
import NowPlaying from './NowPlaying.vue';

const app = useAppStore();
const account = useAccountStore();
const chat = useChatStore();
const emit = defineEmits<{ invite: []; rename: [] }>();

const sub = computed(() => {
  if (chat.status === 'connecting') return 'Đang kết nối…';
  if (chat.status === 'offline') return 'Mất kết nối – đang thử lại…';
  if (chat.typingNames.length) return chat.typingNames.slice(0, 2).join(', ') + ' đang soạn tin…';
  const n = chat.onlineCount;
  return n > 1 ? n + ' người đang online' : 'Chỉ có bạn – gửi link mời để bạn bè vào';
});
</script>

<template>
  <div class="chat-head">
    <div class="head-main">
      <h1 class="head-title"><span data-test="room-name">{{ chat.current?.name }}</span>
        <button class="icon-btn sm" title="Đổi tên phòng" aria-label="Đổi tên phòng" @click="emit('rename')"><Icon name="edit" :size="16" /></button>
      </h1>
      <div class="head-sub">
        <div v-if="chat.people.length" class="stack">
          <Avatar :name="app.myName" :uid="account.myUid" :size="26" />
          <Avatar v-for="p in chat.people.slice(0, 4)" :key="p.uid" :name="p.name" :uid="p.uid" :size="26" />
        </div>
        <span class="status" :class="chat.status" data-test="status"><i class="status-dot" />{{ sub }}</span>
        <span class="sep" />
        <button class="link-btn" data-test="invite" @click="emit('invite')"><Icon name="plus" :size="16" /> Mời thêm</button>
      </div>
      <NowPlaying />
    </div>
    <div class="head-actions">
      <button class="icon-btn" title="Copy link mời" aria-label="Copy link mời" @click="emit('invite')"><Icon name="link" /></button>
      <button class="icon-btn" :class="{ on: app.infoOpen }" title="Thông tin phòng" aria-label="Thông tin phòng" data-test="info" @click="app.toggleInfo()"><Icon name="more" /></button>
    </div>
  </div>
</template>
