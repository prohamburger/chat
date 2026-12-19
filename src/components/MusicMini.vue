<script setup lang="ts">
/**
 * The room's music as the skins show it: a status-bar item (code), a strip by the formula
 * bar (sheet) or a "Now playing" box in the issue details (jira). Controls act for the
 * whole room (owner or chooser); "open" asks the skin to show the room info (search, queue,
 * video).
 */
import { computed, onUnmounted, ref } from 'vue';
import { useMusicStore } from '@/stores/music';
import Icon from './Icon.vue';

const props = defineProps<{ variant: 'code' | 'sheet' | 'jira' }>();
const emit = defineEmits<{ open: [] }>();
const music = useMusicStore();

const EN = { add: 'Play music', listen: 'Listen', stop: 'Stop listening', by: 'picked by', queued: 'queued', back: 'Back 10s', fwd: 'Forward 10s', next: 'Next song', pause: 'Pause for everyone', play: 'Play for everyone', elsewhere: 'Playing from' };
const VI = { add: 'Phát nhạc', listen: 'Nghe cùng', stop: 'Tắt', by: 'chọn bởi', queued: 'bài chờ', back: 'Lùi 10 giây', fwd: 'Tới 10 giây', next: 'Bài tiếp theo', pause: 'Tạm dừng cho cả phòng', play: 'Phát tiếp cho cả phòng', elsewhere: 'Đang nghe nhạc của' };
const L = props.variant === 'sheet' ? VI : EN;

const now = computed(() => music.state.now);
const other = computed(() => (!now.value && !music.playIsHere ? music.playing.now : null)); // music I hear from another room
const at = ref(0);
const dur = computed(() => (music.listening && music.duration) || now.value?.d || 0);
const tick = setInterval(() => {
  const p = music.position();
  at.value = dur.value > 0 ? Math.min(p, dur.value) : p;
  if (now.value?.d && music.state.play && p > now.value.d + 5) music.expire(now.value.id);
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
  <!-- the open room has a song -->
  <div v-if="now" class="mm" :class="['mm-' + variant, { playing: music.state.play }]" data-test="music-mini" :data-v="now.v">
    <img v-if="variant === 'jira'" class="mm-cover" :src="`https://i.ytimg.com/vi/${now.v}/mqdefault.jpg`" alt="" />
    <div class="mm-body">
      <button class="mm-title" :title="now.t + ' · ' + L.by + ' ' + now.n" @click="emit('open')">
        <span class="mm-ic">♪</span><span class="mm-t">{{ now.t }}</span>
      </button>
      <span v-if="variant !== 'code'" class="mm-by">{{ L.by }} {{ now.n }}<template v-if="music.state.q.length"> · {{ music.state.q.length }} {{ L.queued }}</template></span>
      <div v-if="variant === 'jira'" class="mm-prog" :class="{ seek: music.canControl && dur > 0 }" @click="seekAt"><i :style="{ width: pct + '%' }" /></div>
    </div>
    <button v-if="music.blocked && music.listening" class="np-kick" title="Trình duyệt chặn tự phát nhạc: bấm để phát" @click="music.kick++">▶</button>
    <span class="mm-time">{{ fmt(at) }}<template v-if="dur > 0"> / {{ fmt(dur) }}</template></span>
    <span class="mm-ctl">
      <template v-if="music.canControl">
        <button v-if="variant !== 'code'" :title="L.back" @click="jump(-10)"><Icon name="rewind" :size="16" /></button>
        <button :title="music.state.play ? L.pause : L.play" data-test="mm-toggle" @click="music.toggle()"><Icon :name="music.state.play ? 'pause' : 'play'" :size="16" /></button>
        <button v-if="variant !== 'code'" :title="L.fwd" @click="jump(10)"><Icon name="forward" :size="16" /></button>
        <button :title="L.next" data-test="mm-skip" @click="music.skip()"><Icon name="skip" :size="16" /></button>
      </template>
      <button class="mm-listen" :class="{ on: music.listening }" data-test="mm-listen" @click="music.listening = !music.listening">{{ music.listening ? L.stop : L.listen }}</button>
    </span>
  </div>
  <!-- nothing here, but I hear another room's music -->
  <div v-else-if="other" class="mm mm-other" :class="'mm-' + variant" data-test="music-mini-other">
    <span class="mm-ic">♪</span><span class="mm-t" :title="other.t">{{ L.elsewhere }} {{ music.playRoomName }}: {{ other.t }}</span>
    <button class="mm-listen on" @click="music.stop()">{{ L.stop }}</button>
  </div>
  <!-- nothing at all: a way in -->
  <button v-else class="mm mm-idle" :class="'mm-' + variant" data-test="music-mini-add" @click="emit('open')"><span class="mm-ic">♪</span>{{ L.add }}</button>
</template>
