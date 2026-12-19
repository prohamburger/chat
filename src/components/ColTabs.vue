<script setup lang="ts">
import { useAccountStore } from '@/stores/account';
import { useAppStore } from '@/stores/app';

/** Phones have no icon rail: switch between chats and friends here. */
const app = useAppStore();
const account = useAccountStore();
</script>

<template>
  <div class="col-tabs" role="tablist">
    <button role="tab" :class="{ active: app.view === 'chats' }" @click="app.view = 'chats'">Tin nhắn</button>
    <button role="tab" :class="{ active: app.view === 'friends' }" data-test="tab-friends" @click="app.view = 'friends'">Bạn bè<i v-if="account.incoming.length" class="dot-badge" /></button>
  </div>
</template>
