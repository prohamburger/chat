<script setup lang="ts">
/** A small pulsing ♪ next to a room in the skins' room lists while its music plays. */
import { computed } from 'vue';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import { useMusicStore } from '@/stores/music';

const props = defineProps<{ r: string }>();
const app = useAppStore();
const chat = useChatStore();
const music = useMusicStore();
const on = computed(() => (chat.current?.r === props.r ? !!music.state.now && music.state.play : !!app.musicOn[props.r]));
</script>

<template>
  <i v-if="on" class="mmark" data-test="music-notes" title="Playing music" aria-label="Playing music">♪</i>
</template>
