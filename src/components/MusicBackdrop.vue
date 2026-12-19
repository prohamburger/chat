<script setup lang="ts">
/**
 * Behind the messages: the cover of the room's song, enlarged, blurred and faded, drifting
 * slowly while it plays. Decoration only (no pointer events); the YouTube player itself
 * stays a separate, visible frame.
 */
import { computed } from 'vue';
import { useMusicStore } from '@/stores/music';

const music = useMusicStore();
const v = computed(() => music.state.now?.v);
</script>

<template>
  <Transition name="mbg">
    <div v-if="v" :key="v" class="music-bg" :class="{ on: music.state.play }" aria-hidden="true" data-test="music-bg">
      <i :style="{ backgroundImage: `url(https://i.ytimg.com/vi/${v}/hqdefault.jpg)` }" />
    </div>
  </Transition>
</template>
