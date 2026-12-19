<script setup lang="ts">
/**
 * The room's song as a compact bar under the header: cover, title, who chose it, playback
 * buttons (for the owner or the chooser) and progress. The video itself shows in the room
 * info, under "Nghe nhạc chung".
 */
import { computed, onUnmounted, ref } from 'vue';
import { useAppStore } from '@/stores/app';
import { useMusicStore } from '@/stores/music';
import Icon from './Icon.vue';

const music = useMusicStore();
const app = useAppStore();

const now = computed(() => music.state.now);
const at = ref(0);
// Length: from the player here, else as a player shared it. The clock never shows past it,
// and a song past its end (nobody's player noticed) moves on.
const dur = computed(() => (music.listening && music.duration) || now.value?.d || 0);
const tick = setInterval(() => {
  const p = music.position();
  at.value = dur.value > 0 ? Math.min(p, dur.value) : p;
  const t = now.value;
  if (t?.d && music.state.play && p > t.d + 5) music.expire(t.id);
}, 500);
onUnmounted(() => clearInterval(tick));
const pct = computed(() => (dur.value > 0 ? Math.min(100, (at.value / dur.value) * 100) : 0));
const fmt = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function jump(d: number) {
  const to = Math.max(0, music.position() + d);
  music.seek(dur.value > 0 ? Math.min(to, dur.value - 1) : to);
}
function seekAt(e: MouseEvent) {
  if (!music.canControl || dur.value <= 0) return;
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  music.seek(((e.clientX - r.left) / r.width) * dur.value);
}
</script>

<template>
  <div v-if="now" class="now-playing" data-test="now-playing" :data-v="now.v">
    <img class="np-cover" :class="{ on: music.state.play }" :src="`https://i.ytimg.com/vi/${now.v}/default.jpg`" alt="" />
    <div class="np-main">
      <div class="np-line">
        <button class="np-title" :title="now.t + ' · mở hàng đợi'" @click="app.toggleInfo(true)">{{ now.t }}</button>
        <button v-if="music.blocked && music.listening && !music.errorHere" class="np-err np-kick" title="Trình duyệt chặn tự phát nhạc: bấm để phát" data-test="np-kick" @click="music.kick++">▶ Bấm để nghe</button>
        <span v-if="music.errorHere" class="np-err" title="Mở thông tin phòng để thử lại hoặc bỏ qua" data-test="np-error" @click="app.toggleInfo(true)">⚠ không phát được</span>
        <span class="np-by">{{ now.n }} chọn{{ music.state.q.length ? ' · ' + music.state.q.length + ' bài chờ' : '' }}</span>
      </div>
      <div class="np-prog" :class="{ seek: music.canControl && dur > 0 }" @click="seekAt">
        <span class="np-time">{{ fmt(at) }}</span>
        <span class="np-track"><i :style="{ width: pct + '%' }" /></span>
        <span class="np-time">{{ dur > 0 ? fmt(dur) : '--:--' }}</span>
      </div>
    </div>
    <div class="np-ctl">
      <template v-if="music.canControl">
        <button class="icon-btn xs" title="Lùi 10 giây" data-test="np-back" @click="jump(-10)"><Icon name="rewind" :size="18" /></button>
        <button class="icon-btn xs np-play" :title="music.state.play ? 'Tạm dừng cho cả phòng' : 'Phát tiếp cho cả phòng'" data-test="np-toggle" @click="music.toggle()"><Icon :name="music.state.play ? 'pause' : 'play'" :size="18" /></button>
        <button class="icon-btn xs" title="Tới 10 giây" data-test="np-fwd" @click="jump(10)"><Icon name="forward" :size="18" /></button>
        <button class="icon-btn xs" title="Bài tiếp theo" data-test="np-skip" @click="music.skip()"><Icon name="skip" :size="18" /></button>
      </template>
      <button class="np-listen" :class="{ on: music.listening }" data-test="np-listen" @click="music.listening = !music.listening">{{ music.listening ? 'Tắt' : 'Nghe cùng' }}</button>
    </div>
  </div>
</template>
