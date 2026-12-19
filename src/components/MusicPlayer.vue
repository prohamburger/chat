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
// The room I listen to, which may not be the open one: its music goes on while I chat elsewhere.
const ps = computed(() => music.playing);
const now = computed(() => ps.value.now);
const show = computed(() => !!now.value);
const here = computed(() => music.playIsHere);
const pos = () => music.position(ps.value);
/** Under the header's music bar when docked there and the bar is on screen, else a corner. */
const spot = ref<{ top: number; left: number } | null>(null);
function place() {
  const a = music.anchor;
  if (!show.value || !here.value || music.dock !== 'header' || !a?.isConnected) { spot.value = null; return; }
  const r = a.getBoundingClientRect();
  if (!r.width) { spot.value = null; return; }
  const left = Math.max(8, Math.min(r.left, window.innerWidth - 208));
  if (spot.value?.top !== r.bottom + 6 || spot.value.left !== left) spot.value = { top: r.bottom + 6, left };
}
const placer = setInterval(place, 300);
window.addEventListener('resize', place);
onUnmounted(() => { clearInterval(placer); window.removeEventListener('resize', place); });
watch(() => [music.anchor, music.dock, show.value, here.value], () => setTimeout(place));
let player: YTPlayer | null = null;
let ready = false;
let loadedId = '';
let timer: ReturnType<typeof setInterval> | undefined;

async function create() {
  const el = host.value;
  const t = now.value;
  if (!el || !t || player) return;
  let YT: YTNamespace;
  try { YT = await loadApi(); } catch { app.toast('Không tải được trình phát YouTube'); music.stop(); return; }
  if (!show.value || player) return;
  const div = document.createElement('div');
  el.replaceChildren(div);
  loadedId = t.id;
  player = new YT.Player(div, {
    width: '100%', height: '100%', videoId: t.v,
    playerVars: { autoplay: 1, playsinline: 1, rel: 0, start: Math.floor(pos()) },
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
  const p = player, t = now.value, s = ps.value;
  if (!p || !ready || !t) return;
  const want = pos();
  if (loadedId !== t.id) { loadedId = t.id; music.duration = 0; p.loadVideoById({ videoId: t.v, startSeconds: want }); if (!s.play) setTimeout(() => p.pauseVideo(), 800); return; }
  const st = p.getPlayerState(); // 1 playing, 2 paused, 3 buffering, 0 ended, 5 cued, -1 unstarted
  const d = p.getDuration();
  if (d > 0 && Math.abs(music.duration - d) > 1) music.duration = d;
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
watch(() => [now.value?.id, ps.value.play, ps.value.pos, ps.value.at], () => sync());
watch(() => music.volume, (v) => { if (ready) player?.setVolume(v); });
onUnmounted(destroy);

const inCorner = computed(() => !spot.value);
const style = computed(() => (spot.value ? { top: spot.value.top + 'px', left: spot.value.left + 'px' } : undefined));
</script>

<template>
  <div v-if="show && now" class="music-float" :class="{ docked: !inCorner, shift: app.infoOpen && app.skin === 'basic' }" :style="style" data-test="music-player" :data-v="now.v">
    <div v-if="!here" class="music-float-head" data-test="music-elsewhere" :title="now.t + ' · ' + music.playRoomName">
      <Icon name="music" :size="14" /><span class="music-float-title"><b>{{ now.t }}</b><small>Nhạc của {{ music.playRoomName }}</small></span>
    </div>
    <div ref="host" class="music-frame" />
    <div class="music-float-bar">
      <template v-if="inCorner && here && music.canControl">
        <button class="icon-btn xs" :title="music.state.play ? 'Tạm dừng cho cả phòng' : 'Phát tiếp cho cả phòng'" data-test="music-toggle" @click="music.toggle()"><Icon :name="music.state.play ? 'pause' : 'play'" :size="16" /></button>
        <button class="icon-btn xs" title="Bài tiếp theo" data-test="music-skip" @click="music.skip()"><Icon name="skip" :size="16" /></button>
      </template>
      <input class="music-vol" type="range" min="0" max="100" :value="music.volume" title="Âm lượng (chỉ máy bạn)" aria-label="Âm lượng" @input="music.setVolume(Number(($event.target as HTMLInputElement).value))" />
      <button v-if="music.anchor && here" class="icon-btn xs" :title="inCorner ? 'Đưa video về dưới thanh nhạc' : 'Đưa video xuống góc màn hình'" @click="music.setDock(inCorner ? 'header' : 'corner')"><Icon name="pip" :size="14" /></button>
      <button class="icon-btn xs" title="Tắt nhạc ở máy tôi" aria-label="Tắt nhạc ở máy tôi" data-test="music-close" @click="music.stop()"><Icon name="close" :size="14" /></button>
    </div>
  </div>
</template>
