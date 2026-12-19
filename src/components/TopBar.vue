<script setup lang="ts">
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import Avatar from './Avatar.vue';
import Icon from './Icon.vue';

const app = useAppStore();
const chat = useChatStore();
const emit = defineEmits<{ rename: [] }>();
</script>

<template>
  <header class="topbar">
    <button class="icon-btn only-mobile" :class="{ hidden: app.listOpen }" title="Danh sách phòng" aria-label="Danh sách phòng" @click="app.listOpen = true">
      <Icon name="back" />
    </button>
    <div class="brand"><span class="brand-logo"><Icon name="logo" :size="20" /></span><b>Chat nhanh</b><i>.</i></div>
    <label class="search">
      <input v-model="chat.searchQ" type="search" placeholder="Tìm trong tin nhắn" autocomplete="off" aria-label="Tìm trong tin nhắn" />
      <button v-if="chat.searchQ" class="icon-btn sm" title="Xoá tìm kiếm" type="button" @click="chat.searchQ = ''"><Icon name="close" :size="18" /></button>
      <Icon v-else name="search" :size="20" />
    </label>
    <div class="top-actions">
      <button v-if="app.canInstall" class="icon-btn" title="Cài ứng dụng" aria-label="Cài ứng dụng" @click="app.install()"><Icon name="install" /></button>
      <button class="icon-btn" :class="{ on: app.pushOn }" :title="app.pushOn ? 'Tắt thông báo' : 'Bật thông báo tin nhắn mới'" aria-label="Thông báo" data-test="push" @click="app.togglePush(chat.bus)">
        <Icon :name="app.pushOn ? 'bell' : 'bellOff'" />
      </button>
      <button class="me" title="Đổi tên hiển thị" data-test="me" @click="emit('rename')">
        <Avatar :name="app.myName" :size="36" />
        <span class="me-name">{{ app.myName }}</span>
      </button>
    </div>
  </header>
</template>
