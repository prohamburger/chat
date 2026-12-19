<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { fmtDuration } from '@/lib/text';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import type { VoiceRef } from '@/types';
import Icon from './Icon.vue';

const props = defineProps<{ voice: VoiceRef }>();
const chat = useChatStore();
const app = useAppStore();
const playing = ref(false);
const loading = ref(false);
const progress = ref(0);
let audio: HTMLAudioElement | null = null;

// A waveform look, stable per clip.
const bars = computed(() => {
  let s = 0;
  for (const c of props.voice.i) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return Array.from({ length: 28 }, () => { s = (s * 1103515245 + 12345) >>> 0; return 25 + (s % 75); });
});

async function toggle() {
  if (audio && playing.value) { audio.pause(); return; }
  if (!audio) {
    loading.value = true;
    const url = await chat.attachmentUrl(props.voice.i, props.voice.type);
    loading.value = false;
    if (!url) return app.toast('Tin nhắn thoại không còn trên máy chủ');
    audio = new Audio(url);
    audio.ontimeupdate = () => { progress.value = audio!.duration ? audio!.currentTime / audio!.duration : 0; };
    audio.onplay = () => { playing.value = true; };
    audio.onpause = () => { playing.value = false; };
    audio.onended = () => { playing.value = false; progress.value = 0; };
  }
  try { await audio.play(); } catch {
    app.toast('Trình duyệt này không phát được định dạng ' + props.voice.type.split(';')[0]);
  }
}
onBeforeUnmount(() => { audio?.pause(); audio = null; });
</script>

<template>
  <div class="voice">
    <button class="voice-play" :aria-label="playing ? 'Dừng' : 'Phát'" @click.stop="toggle">
      <span v-if="loading" class="spin" /><Icon v-else :name="playing ? 'pause' : 'play'" :size="18" />
    </button>
    <span class="wave"><i v-for="(h, i) in bars" :key="i" :style="{ height: h + '%' }" :class="{ done: i / bars.length < progress }" /></span>
    <span class="voice-dur">{{ fmtDuration(voice.dur) }}</span>
  </div>
</template>
