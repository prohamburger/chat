<script setup lang="ts">
/**
 * The shared song of the room I listen to, played here in the official YouTube player and kept
 * in step with everyone: it follows the shared state and corrects drift every two seconds.
 * Plays once I chose "Nghe cùng"; shown in that room's info, hidden (still playing) elsewhere.
 */
import { computed, onUnmounted, ref, watch } from 'vue';
import { useAppStore } from '@/stores/app';
import { useMusicStore } from '@/stores/music';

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
/*
 * The player is one element for the whole app (moving an iframe reloads it, and the music
 * would stop): it is laid exactly over the empty slot in the room info ("Nghe nhạc chung"),
 * clipped to the panel's scrolling area. No slot on screen (another room, info closed): it is
 * moved off screen and keeps playing.
 */
interface Spot { top: number; left: number; width: number; height: number; clip: string }
const spot = ref<Spot | null>(null);
function scrollBox(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll') return p;
  }
  return null;
}
function place() {
  const s = music.slot;
  if (!show.value || !here.value || !s?.isConnected) { if (spot.value) spot.value = null; return; }
  const r = s.getBoundingClientRect();
  if (!r.width || !r.height) { if (spot.value) spot.value = null; return; }
  const box = scrollBox(s)?.getBoundingClientRect();
  const cutTop = box ? Math.max(0, box.top - r.top) : 0;
  const cutBottom = box ? Math.max(0, r.bottom - box.bottom) : 0;
  const next = { top: r.top, left: r.left, width: r.width, height: r.height, clip: `inset(${cutTop}px 0 ${cutBottom}px 0 round 10px)` };
  const o = spot.value;
  if (!o || o.top !== next.top || o.left !== next.left || o.width !== next.width || o.height !== next.height || o.clip !== next.clip) spot.value = next;
}
let frame = 0;
const follow = () => { place(); frame = requestAnimationFrame(follow); }; // keeps up with scrolling and panel animations
watch(show, (v) => { cancelAnimationFrame(frame); if (v) follow(); else spot.value = null; }, { immediate: true });
onUnmounted(() => cancelAnimationFrame(frame));
let player: YTPlayer | null = null;
let ready = false;
let loadedId = '';
let timer: ReturnType<typeof setInterval> | undefined;

async function create() {
  const el = host.value;
  const t = now.value;
  if (!el || !t || player) return;
  let YT: YTNamespace;
  try { YT = await loadApi(); } catch { app.toast('Không tải được trình phát YouTube, kiểm tra mạng rồi bấm Nghe cùng lại'); return; }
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
        const t = now.value;
        if (!t || music.playError?.id === t.id) return;
        music.playError = { id: t.id, code: e.data };
        // 100: gone or private; 101/150: its owner forbids playing it outside YouTube. Those are the
        // video's own problem: the owner's or the chooser's device moves the room on. Any other
        // failure may be only mine (network, browser): never skip for the room because of it.
        const videoFault = e.data === 100 || e.data === 101 || e.data === 150;
        if (videoFault && here.value && music.canControl) {
          app.toast('Bài "' + t.t + '" không phát được ngoài YouTube, chuyển bài tiếp');
          music.ended(t.id);
        }
      },
    },
  });
  clearInterval(timer);
  timer = setInterval(sync, 2000);
}
function destroy() {
  clearInterval(timer);
  music.blocked = false;
  try { player?.destroy(); } catch {}
  player = null; ready = false; loadedId = '';
}

/** Follow the shared state: right song, playing or paused, at the right second. */
function sync() {
  const p = player, t = now.value, s = ps.value;
  if (!p || !ready || !t) return;
  const want = pos();
  if (loadedId !== t.id) { loadedId = t.id; music.duration = 0; music.playError = null; stuck = 0; p.loadVideoById({ videoId: t.v, startSeconds: want }); if (!s.play) setTimeout(() => p.pauseVideo(), 800); return; }
  if (music.playError?.id === t.id) return; // it failed here: don't keep retrying it every 2 s
  const st = p.getPlayerState(); // 1 playing, 2 paused, 3 buffering, 0 ended, 5 cued, -1 unstarted
  const d = p.getDuration();
  if (d > 0 && Math.abs(music.duration - d) > 1) music.duration = d;
  if (d > 0 && (!t.d || Math.abs(t.d - d) >= 2)) music.setLength(t.id, d);
  if (s.play && d > 0 && want > d + 3) return void music.ended(t.id); // it ended while nobody was listening
  const off = Math.abs(p.getCurrentTime() - want);
  if (s.play) {
    // Still not playing after being asked: the browser wants a click first (autoplay policy).
    if (st === 1 || st === 3) { stuck = 0; music.blocked = false; } else if (st !== 0 && ++stuck >= 2) music.blocked = true;
    if (st !== 1 && st !== 3 && st !== 0) p.playVideo();
    if (off > 2 && st !== 3) p.seekTo(want, true);
  } else {
    stuck = 0; music.blocked = false;
    if (st === 1 || st === 3) p.pauseVideo();
    if (off > 1) p.seekTo(want, true);
  }
}

watch(show, (v) => { if (v) setTimeout(create); else destroy(); }, { immediate: true });
watch(() => [now.value?.id, ps.value.play, ps.value.pos, ps.value.at], () => sync());
watch(() => music.volume, (v) => { if (ready) player?.setVolume(v); });
// A click anywhere on the page lets the browser start the song: try then.
let stuck = 0;
function unblock() { if (music.blocked && ready && player) { player.seekTo(pos(), true); player.playVideo(); } }
watch(() => music.kick, unblock);
window.addEventListener('pointerdown', unblock, true);
window.addEventListener('keydown', unblock, true);
onUnmounted(() => { window.removeEventListener('pointerdown', unblock, true); window.removeEventListener('keydown', unblock, true); });
// "Thử lại" clears the error: load the song again.
watch(() => music.playError, (e, before) => { if (!e && before) { loadedId = ''; sync(); } });
onUnmounted(destroy);

const style = computed(() => {
  const s = spot.value;
  return s ? { top: s.top + 'px', left: s.left + 'px', width: s.width + 'px', height: s.height + 'px', clipPath: s.clip } : undefined;
});
</script>

<template>
  <div v-if="show && now" class="music-float" :class="{ off: !spot }" :style="style" :aria-hidden="!spot" data-test="music-player" :data-v="now.v" :data-shown="spot ? '1' : '0'">
    <div ref="host" class="music-frame" />
  </div>
</template>
