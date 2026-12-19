<script setup lang="ts">
/** Music notes floating up from a room's avatar while its shared music plays. */
import { computed } from 'vue';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import { useMusicStore } from '@/stores/music';

const props = defineProps<{ r?: string }>();
const app = useAppStore();
const chat = useChatStore();
const music = useMusicStore();
const on = computed(() => !!props.r && (chat.current?.r === props.r ? !!music.state.now && music.state.play : !!app.musicOn[props.r]));
</script>

<template>
  <span v-if="on" class="mnotes" data-test="music-notes" title="Đang phát nhạc" aria-label="Đang phát nhạc"><b>♪</b><i>♪</i><i>♫</i><i>♪</i></span>
</template>
