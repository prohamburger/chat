<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAccountStore } from '@/stores/account';
import { SKINS, useAppStore } from '@/stores/app';
import Icon from './Icon.vue';

const app = useAppStore();
const account = useAccountStore();
function show(v: 'chats' | 'friends') { app.view = v; app.listOpen = true; }
const total = computed(() => Object.values(app.unread).reduce((a, b) => a + b, 0));
const skinOpen = ref(false);
const dark = computed(() => app.theme === 'dark' || (app.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches));
</script>

<template>
  <nav class="rail" aria-label="Điều hướng">
    <button class="rail-btn" :class="{ active: app.view === 'chats' }" title="Tin nhắn" data-test="nav-chats" @click="show('chats')">
      <Icon name="chat" /><span v-if="total" class="dot-badge" />
    </button>
    <button class="rail-btn" :class="{ active: app.view === 'friends' }" title="Bạn bè" data-test="nav-friends" @click="show('friends')">
      <Icon name="people" /><span v-if="account.incoming.length" class="dot-badge" />
    </button>
    <button class="rail-btn" :class="{ active: app.infoOpen }" title="Thông tin phòng" @click="app.toggleInfo()"><Icon name="info" /></button>
    <div class="rail-sep" />
    <div class="skin-wrap">
      <button class="rail-btn" :class="{ active: skinOpen }" title="Chọn giao diện" data-test="skin" @click="skinOpen = !skinOpen"><Icon name="grid" /></button>
      <div v-if="skinOpen" class="skin-menu" role="menu" data-test="skin-menu">
        <button v-for="s in SKINS" :key="s.id" role="menuitemradio" :aria-checked="app.skin === s.id" :class="{ active: app.skin === s.id }" :data-skin-id="s.id" @click="app.setSkin(s.id); skinOpen = false">
          <span class="skin-sw" :style="{ background: `linear-gradient(135deg, ${s.colors[0]} 50%, ${s.colors[1]} 50%)` }" />{{ s.name }}
        </button>
      </div>
    </div>
    <div class="theme-switch" role="group" aria-label="Giao diện">
      <button :class="{ active: !dark }" title="Giao diện sáng" @click="app.setTheme('light')"><Icon name="sun" :size="20" /></button>
      <button :class="{ active: dark }" title="Giao diện tối" @click="app.setTheme('dark')"><Icon name="moon" :size="20" /></button>
    </div>
  </nav>
</template>
