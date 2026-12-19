<script setup lang="ts">
/**
 * "Nghe nhạc chung" in the room info: search YouTube (suggestions while typing, videos on
 * Enter) or paste a link, add to the room's queue, and see/manage what plays next.
 */
import { computed, onUnmounted, ref, watch } from 'vue';
import { SERVER_URL } from '@/config';
import { useChatStore } from '@/stores/chat';
import { useMusicStore, videoIdOf, type VideoInfo } from '@/stores/music';
import Icon from './Icon.vue';

const music = useMusicStore();
const open = ref(false);
const videoSlot = ref<HTMLElement | null>(null);
watch(videoSlot, (el) => { music.slot = el; });
onUnmounted(() => { if (music.slot === videoSlot.value || !videoSlot.value) music.slot = null; });
const chat = useChatStore();
watch(() => chat.current?.r, () => { open.value = false; q.value = ''; results.value = []; note.value = ''; });
const q = ref('');
const suggestions = ref<string[]>([]);
const results = ref<VideoInfo[]>([]);
const note = ref('');
const busy = ref(false);
const box = ref<HTMLInputElement>();

const api = (path: string) => new URL('/api/yt/' + path, SERVER_URL || location.origin).href;
async function getJson<T>(path: string): Promise<{ ok: boolean; status: number; body: T | null }> {
  try {
    const r = await fetch(api(path));
    return { ok: r.ok, status: r.status, body: await r.json().catch(() => null) };
  } catch { return { ok: false, status: 0, body: null }; }
}

let typed = 0;
watch(q, (text) => {
  const mine = ++typed;
  note.value = '';
  const id = videoIdOf(text);
  if (id) { suggestions.value = []; lookUp(id); return; }
  if (!text.trim()) { suggestions.value = []; results.value = []; return; }
  setTimeout(async () => {
    if (mine !== typed) return;
    const r = await getJson<string[]>('suggest?q=' + encodeURIComponent(text.trim()));
    if (mine === typed) suggestions.value = Array.isArray(r.body) ? r.body : [];
  }, 250);
});

/** A pasted link: show that one video. */
async function lookUp(v: string) {
  busy.value = true;
  const r = await getJson<VideoInfo & { error?: string }>('info?v=' + v);
  busy.value = false;
  if (r.body?.error === 'noembed') { results.value = []; note.value = 'Video này không cho phát ngoài YouTube.'; return; }
  results.value = [r.body && !r.body.error ? r.body : { v, t: 'Video YouTube', c: '', th: `https://i.ytimg.com/vi/${v}/default.jpg` }];
}

async function search(text = q.value) {
  const t = text.trim();
  if (!t) return;
  const id = videoIdOf(t);
  if (id) return lookUp(id);
  q.value = t;
  suggestions.value = [];
  typed++;
  busy.value = true;
  const r = await getJson<VideoInfo[] | { error: string }>('search?q=' + encodeURIComponent(t));
  busy.value = false;
  if (Array.isArray(r.body)) {
    results.value = r.body;
    note.value = r.body.length ? '' : 'Không tìm thấy bài nào. Thử từ khoá khác hoặc dán link YouTube.';
  } else {
    results.value = [];
    const err = (r.body as { error?: string } | null)?.error;
    note.value = err === 'nokey' ? 'Tìm kiếm YouTube chưa được bật trên máy chủ. Hãy mở YouTube, chép link bài hát rồi dán vào đây.'
      : err === 'quota' ? 'Hôm nay đã hết lượt tìm kiếm YouTube. Hãy dán link bài hát.'
        : 'Không tìm được lúc này. Hãy dán link YouTube.';
  }
}

async function add(v: VideoInfo) {
  if (await music.add(v)) { q.value = ''; results.value = []; suggestions.value = []; }
}
function start() { open.value = true; setTimeout(() => box.value?.focus()); }
const ytSearch = computed(() => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q.value.trim()));
/** YouTube player error codes, for people. */
function errorText(code: number) {
  if (code === 101 || code === 150) return 'Chủ video không cho phát bài này ngoài YouTube.';
  if (code === 100) return 'Video không còn tồn tại hoặc đã để riêng tư.';
  if (code === 152 || code === 153) return 'YouTube từ chối trình phát trên trang này (lỗi ' + code + ').';
  return 'Máy bạn không phát được bài này (lỗi ' + code + '), có thể do mạng hoặc trình duyệt.';
}
const thumb = (v: string) => `https://i.ytimg.com/vi/${v}/default.jpg`;
</script>

<template>
  <section class="info-sec music-sec" data-test="music">
    <h4><Icon name="music" :size="18" /> Nghe nhạc chung <small v-if="music.state.q.length">({{ music.state.q.length }} bài chờ)</small></h4>
    <!-- the YouTube player (MusicPlayer) is laid over this slot -->
    <div v-if="music.listening && music.state.now" ref="videoSlot" class="music-slot" data-test="music-slot" />
    <p v-if="!music.playIsHere && music.playing.now" class="music-elsewhere" data-test="music-elsewhere">
      <Icon name="music" :size="16" />
      <span><b :title="music.playing.now.t">{{ music.playing.now.t }}</b><small>Đang nghe nhạc của {{ music.playRoomName }}</small></span>
      <button class="link-btn" @click="music.stop()">Tắt</button>
    </p>

    <div v-if="music.state.now" class="music-now">
      <img :src="thumb(music.state.now.v)" alt="" />
      <div class="music-now-main">
        <b :title="music.state.now.t">{{ music.state.now.t }}</b>
        <small>{{ music.state.play ? 'Đang phát' : 'Tạm dừng' }} · {{ music.state.now.n }} chọn</small>
      </div>
      <button v-if="music.canControl" class="icon-btn sm" :title="music.state.play ? 'Tạm dừng' : 'Phát tiếp'" @click="music.toggle()"><Icon :name="music.state.play ? 'pause' : 'play'" :size="18" /></button>
      <button v-if="music.canControl" class="icon-btn sm" title="Bài tiếp theo" @click="music.skip()"><Icon name="skip" :size="18" /></button>
      <button v-if="music.canRemove(music.state.now)" class="icon-btn sm" title="Xoá bài đang phát (phát bài tiếp theo)" data-test="music-remove-now" @click="music.remove(music.state.now.id)"><Icon name="close" :size="18" /></button>
    </div>
    <p v-if="music.errorHere" class="music-error" data-test="music-error">
      <span>⚠ {{ errorText(music.errorHere.code) }}</span>
      <button class="link-btn" @click="music.playError = null">Thử lại</button>
      <button v-if="music.canControl" class="link-btn" data-test="music-error-skip" @click="music.skip()">Bỏ qua bài này</button>
    </p>
    <div v-if="music.state.now" class="music-listen-row">
      <button class="btn sm music-listen" :class="{ on: music.listening }" data-test="music-listen" @click="music.listening = !music.listening">
        {{ music.listening ? 'Đang nghe · Tắt' : 'Nghe cùng mọi người' }}
      </button>
      <input v-if="music.listening" class="music-vol" type="range" min="0" max="100" :value="music.volume" title="Âm lượng (chỉ máy bạn)" aria-label="Âm lượng" @input="music.setVolume(Number(($event.target as HTMLInputElement).value))" />
    </div>

    <button v-if="!open" class="invite-row" data-test="music-open" @click="start"><span>Phát nhạc</span><Icon name="music" :size="18" /></button>
    <div v-else class="music-search">
      <form class="music-box" @submit.prevent="search()">
        <Icon name="search" :size="18" />
        <input ref="box" v-model="q" placeholder="Tìm bài hát hoặc dán link YouTube" aria-label="Tìm bài hát" data-test="music-q" />
        <button v-if="q" type="button" class="icon-btn xs" title="Xoá" @click="q = ''"><Icon name="close" :size="14" /></button>
      </form>
      <ul v-if="suggestions.length" class="music-suggest">
        <li v-for="s in suggestions" :key="s" @mousedown.prevent="search(s)"><Icon name="search" :size="14" />{{ s }}</li>
      </ul>
      <p v-if="busy" class="muted">Đang tìm…</p>
      <ul v-if="results.length" class="music-results" data-test="music-results">
        <li v-for="r in results" :key="r.v">
          <img :src="r.th || thumb(r.v)" alt="" />
          <span class="music-r-main"><b :title="r.t">{{ r.t }}</b><small>{{ r.c }}</small></span>
          <button class="btn sm" data-test="music-add" @click="add(r)">{{ music.state.now ? 'Thêm' : 'Phát' }}</button>
        </li>
      </ul>
      <p v-if="note" class="muted music-note">{{ note }} <a v-if="q.trim() && !note.includes('không cho phát')" :href="ytSearch" target="_blank" rel="noopener">Mở YouTube ↗</a></p>
      <button class="link-btn" @click="open = false">Đóng tìm kiếm</button>
    </div>

    <template v-if="music.state.q.length">
      <p class="music-label">Tiếp theo</p>
      <ol class="music-queue" data-test="music-queue">
        <li v-for="(t, i) in music.state.q" :key="t.id" :data-v="t.v">
          <span class="music-i">{{ i + 1 }}</span>
          <span class="music-r-main"><b :title="t.t">{{ t.t }}</b><small>{{ t.n }} chọn</small></span>
          <button v-if="music.canBump && i > 0" class="icon-btn xs" title="Ưu tiên phát tiếp theo" data-test="music-bump" @click="music.bump(t.id)"><Icon name="up" :size="16" /></button>
          <button v-if="music.canRemove(t)" class="icon-btn xs" title="Xoá khỏi hàng đợi" data-test="music-remove" @click="music.remove(t.id)"><Icon name="close" :size="16" /></button>
        </li>
      </ol>
    </template>
  </section>
</template>
