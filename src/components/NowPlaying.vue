<script setup lang="ts">
/** One line: the room's song playing now, who chose it, and a button to listen along. */
import { useAppStore } from '@/stores/app';
import { useMusicStore } from '@/stores/music';
import Icon from './Icon.vue';

const music = useMusicStore();
const app = useAppStore();
</script>

<template>
  <div v-if="music.state.now" class="now-playing" data-test="now-playing" :data-v="music.state.now.v">
    <Icon name="music" :size="15" class="np-ic" :class="{ on: music.state.play }" />
    <button class="np-title" :title="music.state.now.t + ' · mở hàng đợi'" @click="app.toggleInfo(true)">{{ music.state.now.t }}</button>
    <span class="np-by">· {{ music.state.now.n }} chọn{{ music.state.play ? '' : ' · tạm dừng' }}{{ music.state.q.length ? ' · ' + music.state.q.length + ' bài chờ' : '' }}</span>
    <button class="np-listen" :class="{ on: music.listening }" data-test="np-listen" @click="music.listening = !music.listening">{{ music.listening ? 'Đang nghe' : 'Nghe cùng' }}</button>
  </div>
</template>
