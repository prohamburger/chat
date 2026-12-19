<script setup lang="ts">
import { computed } from 'vue';
import { useAppStore } from '@/stores/app';
import Icon from './Icon.vue';

const app = useAppStore();
const total = computed(() => Object.values(app.unread).reduce((a, b) => a + b, 0));
const dark = computed(() => app.theme === 'dark' || (app.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches));
</script>

<template>
  <nav class="rail" aria-label="Điều hướng">
    <button class="rail-btn active" title="Tin nhắn" @click="app.listOpen = true">
      <Icon name="chat" /><span v-if="total" class="dot-badge" />
    </button>
    <button class="rail-btn" :class="{ active: app.infoOpen }" title="Thông tin phòng" @click="app.toggleInfo()"><Icon name="info" /></button>
    <div class="rail-sep" />
    <div class="theme-switch" role="group" aria-label="Giao diện">
      <button :class="{ active: !dark }" title="Giao diện sáng" @click="app.setTheme('light')"><Icon name="sun" :size="20" /></button>
      <button :class="{ active: dark }" title="Giao diện tối" @click="app.setTheme('dark')"><Icon name="moon" :size="20" /></button>
    </div>
  </nav>
</template>
