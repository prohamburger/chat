<script setup lang="ts">
import { ref } from 'vue';
import { useAccountStore, type Person } from '@/stores/account';
import { useAppStore } from '@/stores/app';
import type { Room } from '@/types';
import Avatar from './Avatar.vue';
import MusicNotes from './MusicNotes.vue';
import ColTabs from './ColTabs.vue';
import Icon from './Icon.vue';

const account = useAccountStore();
const app = useAppStore();
const emit = defineEmits<{ open: [room: Room] }>();
const email = ref('');
const adding = ref(false);

async function add() {
  if (!email.value.trim()) return;
  adding.value = true;
  if (await account.addFriend(email.value.trim())) email.value = '';
  adding.value = false;
}
async function chat(p: Person) {
  try {
    const room = await account.openDm(p);
    if (room) { app.view = 'chats'; emit('open', room); }
  } catch (e) { app.toast((e as Error).message); }
}
/** Unread messages in the direct chat with this friend. */
function unreadOf(p: Person) {
  const room = app.rooms.find((x) => x.dm === p.id);
  return room ? app.unread[room.r] || 0 : 0;
}
const dmRoom = (p: Person) => app.rooms.find((x) => x.dm === p.id)?.r;
async function unfriend(p: Person) {
  const ok = await app.ask({ title: 'Huỷ kết bạn với ' + p.name + '?', ok: 'Huỷ kết bạn', danger: true, input: false });
  if (ok) await account.removeFriend(p);
}
</script>

<template>
  <aside class="rooms-col friends-col" :class="{ open: app.listOpen }">
    <ColTabs />
    <div class="rooms-head"><h2>Bạn bè</h2></div>
    <div v-if="account.stage !== 'ready'" class="friends-empty">
      <p>Đăng nhập để kết bạn và nhắn tin riêng.</p>
      <button v-if="!account.user" class="btn" @click="account.loginOpen = 'login'">Đăng nhập</button>
    </div>
    <div v-else class="friends-scroll">
      <form class="add-friend" @submit.prevent="add">
        <input v-model="email" type="email" placeholder="Email của bạn bè" data-test="friend-email" />
        <button class="icon-btn accent" title="Kết bạn" :disabled="adding" data-test="friend-add"><Icon name="personAdd" /></button>
      </form>

      <template v-if="account.incoming.length">
        <h4 class="list-label">Lời mời kết bạn</h4>
        <ul class="people">
          <li v-for="p in account.incoming" :key="p.id" data-test="incoming">
            <Avatar :name="p.name" :uid="'u_' + p.id" :size="40" />
            <span class="people-name">{{ p.name }}<small>{{ p.email }}</small></span>
            <button class="btn sm" data-test="accept" @click="account.acceptFriend(p)">Đồng ý</button>
            <button class="icon-btn sm" title="Từ chối" @click="account.removeFriend(p)"><Icon name="close" :size="18" /></button>
          </li>
        </ul>
      </template>

      <h4 class="list-label">Bạn bè <small>({{ account.friends.length }})</small></h4>
      <ul class="people">
        <li v-for="p in account.friends" :key="p.id" class="friend" :data-friend="p.email" @click="chat(p)">
          <span class="av-wrap"><Avatar :name="p.name" :uid="'u_' + p.id" :size="40" /><MusicNotes :r="dmRoom(p)" /></span>
          <span class="people-name">{{ p.name }}<small>{{ p.email }}</small></span>
          <span v-if="unreadOf(p)" class="badge" data-test="badge" :title="unreadOf(p) + ' tin nhắn chưa đọc'">{{ unreadOf(p) > 99 ? '99+' : unreadOf(p) }}</span>
          <button class="icon-btn sm accent" title="Nhắn tin" @click.stop="chat(p)"><Icon name="chat" :size="18" /></button>
          <button class="icon-btn sm" title="Huỷ kết bạn" @click.stop="unfriend(p)"><Icon name="close" :size="18" /></button>
        </li>
        <li v-if="!account.friends.length" class="muted empty-li">Chưa có bạn bè. Nhập email của bạn bè (người đó cần đăng nhập Chat nhanh một lần) để gửi lời mời.</li>
      </ul>

      <template v-if="account.outgoing.length">
        <h4 class="list-label">Đã gửi lời mời</h4>
        <ul class="people">
          <li v-for="p in account.outgoing" :key="p.id">
            <Avatar :name="p.name" :uid="'u_' + p.id" :size="40" />
            <span class="people-name">{{ p.name }}<small>{{ p.email }}</small></span>
            <button class="link-btn" @click="account.removeFriend(p)">Huỷ</button>
          </li>
        </ul>
      </template>
    </div>
  </aside>
</template>
