<script setup lang="ts">
/**
 * The room's shared song, played here in the official YouTube player (kept visible, as
 * YouTube's terms require) and kept in step with everyone: it follows the shared state and
 * corrects drift every two seconds. Shown once I chose "Nghe cùng".
 */
import { computed, onUnmounted, ref, watch } from 'vue';
import { useAppStore } from '@/stores/app';
import { useMusicStore } from '@/stores/music';
import Icon from './Icon.vue';

interface YTPlayer {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  playVideo(): void; pauseVideo(): void; seekTo(s: number, allowAhead: boolean): void;
  getCurrentTime(): number; getDuration(): number; getPlayerState(): number;
  setVolume(v: number): void; destroy(): void;
}
type YTNamespace = { Player: new (el: HTMLElement, o: object) => YTPlayer };
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }

let apiLoading: Promise<YTNamespace> | null = null;
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiLoading ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { apiLoading = null; reject(new Error('YouTube')); };
    document.head.appendChild(s);
  });
  return apiLoading;
}

const music = useMusicStore();
const app = useAppStore();
const host = ref<HTMLElement>();
const side = ref<'right' | 'left'>('right');
const now = computed(() => music.state.now);
const show = computed(() => music.listening && !!now.value);
let player: YTPlayer | null = null;
let ready = false;
let loadedId = '';
let timer: ReturnType<typeof setInterval> | undefined;

async function create() {
  const el = host.value;
  const t = now.value;
  if (!el || !t || player) return;
  let YT: YTNamespace;
  try { YT = await loadApi(); } catch { app.toast('Không tải được trình phát YouTube'); music.listening = false; return; }
  if (!show.value || player) return;
  const div = document.createElement('div');
  el.replaceChildren(div);
  loadedId = t.id;
  player = new YT.Player(div, {
    width: '100%', height: '100%', videoId: t.v,
    playerVars: { autoplay: 1, playsinline: 1, rel: 0, start: Math.floor(music.position()) },
    events: {
      onReady: () => { ready = true; player?.setVolume(music.volume); sync(); },
      onStateChange: (e: { data: number }) => { if (e.data === 0 && now.value) music.ended(now.value.id); },
      onError: (e: { data: number }) => {
        if (!now.value) return;
        app.toast(e.data === 101 || e.data === 150 ? 'Bài này không cho phát ngoài YouTube, chuyển bài tiếp' : 'Không phát được bài này, chuyển bài tiếp');
        music.ended(now.value.id);
      },
    },
  });
  clearInterval(timer);
  timer = setInterval(sync, 2000);
}
function destroy() {
  clearInterval(timer);
  try { player?.destroy(); } catch {}
  player = null; ready = false; loadedId = '';
}

/** Follow the shared state: right song, playing or paused, at the right second. */
function sync() {
  const p = player, t = now.value, s = music.state;
  if (!p || !ready || !t) return;
  const want = music.position();
  if (loadedId !== t.id) { loadedId = t.id; p.loadVideoById({ videoId: t.v, startSeconds: want }); if (!s.play) setTimeout(() => p.pauseVideo(), 800); return; }
  const st = p.getPlayerState(); // 1 playing, 2 paused, 3 buffering, 0 ended, 5 cued, -1 unstarted
  const d = p.getDuration();
  if (s.play && d > 0 && want > d + 3) return void music.ended(t.id); // it ended while nobody was listening
  const off = Math.abs(p.getCurrentTime() - want);
  if (s.play) {
    if (st !== 1 && st !== 3 && st !== 0) p.playVideo();
    if (off > 2 && st !== 3) p.seekTo(want, true);
  } else {
    if (st === 1 || st === 3) p.pauseVideo();
    if (off > 1) p.seekTo(want, true);
  }
}

watch(show, (v) => { if (v) setTimeout(create); else destroy(); }, { immediate: true });
watch(() => [now.value?.id, music.state.play, music.state.pos, music.state.at], () => sync());
watch(() => music.volume, (v) => { if (ready) player?.setVolume(v); });
onUnmounted(destroy);

const elapsed = ref(0);
const tick = setInterval(() => { elapsed.value = music.position(); }, 1000);
onUnmounted(() => clearInterval(tick));
const fmt = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
</script>

<template>
  <div v-if="show && now" class="music-float" :class="[side, { shift: app.infoOpen && app.skin === 'basic' }]" data-test="music-player">
    <div class="music-float-head">
      <Icon name="music" :size="16" />
      <span class="music-float-title" :title="now.t">{{ now.t }}</span>
      <button class="icon-btn xs" title="Đổi góc" @click="side = side === 'right' ? 'left' : 'right'">⇆</button>
      <button class="icon-btn xs" title="Tắt nhạc ở máy tôi" aria-label="Tắt nhạc ở máy tôi" data-test="music-close" @click="music.listening = false"><Icon name="close" :size="14" /></button>
    </div>
    <div ref="host" class="music-frame" />
    <div class="music-float-bar">
      <button v-if="music.canControl" class="icon-btn xs" :title="music.state.play ? 'Tạm dừng cho cả phòng' : 'Phát tiếp cho cả phòng'" data-test="music-toggle" @click="music.toggle()"><Icon :name="music.state.play ? 'pause' : 'play'" :size="18" /></button>
      <button v-if="music.canControl" class="icon-btn xs" title="Bài tiếp theo" data-test="music-skip" @click="music.skip()"><Icon name="skip" :size="18" /></button>
      <span class="music-time">{{ fmt(elapsed) }}</span>
      <span class="music-by">{{ now.n }} chọn</span>
      <input class="music-vol" type="range" min="0" max="100" :value="music.volume" title="Âm lượng (chỉ máy bạn)" aria-label="Âm lượng" @input="music.setVolume(Number(($event.target as HTMLInputElement).value))" />
    </div>
  </div>
</template>
