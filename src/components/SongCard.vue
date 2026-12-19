<script setup lang="ts">
/**
 * A song someone picked, as a card in the chat: the others score it (1–5 stars) and everyone
 * answers "listen again?". When more than half of the people online say yes (both, in a
 * direct chat), the song goes back into the room's queue.
 */
import { computed, ref } from 'vue';
import { identity } from '@/services/identity';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import { useMusicStore } from '@/stores/music';
import type { Message } from '@/types';

const props = defineProps<{ m: Message }>();
const chat = useChatStore();
const music = useMusicStore();
const app = useAppStore();

const song = computed(() => props.m.song!);
const mine = computed(() => props.m.uid === identity.uid);
const rates = computed(() => Object.values(props.m.rates || {}));
const avg = computed(() => (rates.value.length ? rates.value.reduce((a, x) => a + x.s, 0) / rates.value.length : 0));
/** Scored 5 stars (the average rounds to 5): the card turns gold. */
const gold = computed(() => rates.value.length > 0 && avg.value >= 4.5);
const myScore = computed(() => props.m.rates?.[identity.uid]?.s || 0);
const hover = ref(0);
const shown = computed(() => hover.value || myScore.value);
const raters = computed(() => rates.value.map((x) => x.n + ' ' + x.s + '★').join(', '));

const votes = computed(() => Object.values(props.m.again || {}));
const yes = computed(() => votes.value.filter((x) => x.y));
const no = computed(() => votes.value.filter((x) => !x.y));
const myVote = computed(() => props.m.again?.[identity.uid]?.y);
/** More than half of the people online here, me included (a direct chat: both). */
const need = computed(() => Math.floor(Math.max(1, chat.onlineCount) / 2) + 1);
const isNow = computed(() => music.state.now?.src === props.m.id);
/** Its place in the queue (1 = next), 0 = not waiting. */
const queued = computed(() => music.queued(props.m.id));
const link = computed(() => 'https://www.youtube.com/watch?v=' + song.value.v);
const tag = computed(() => (isNow.value ? '▶ Đang phát' : queued.value ? '⏳ Chờ #' + queued.value : ''));
/** The short note beside the vote (the full one is its tooltip). */
const voteShort = computed(() => (queued.value ? '↻ #' + queued.value : ''));
const voteNote = computed(() => {
  if (queued.value) return isNow.value ? 'sẽ phát lại lần nữa (vị trí ' + queued.value + ' trong hàng đợi)' : 'đã vào hàng đợi';
  // The votes already brought it back once: a new round starts by taking a "yes" back and giving it again.
  if (yes.value.length >= need.value) return 'đã đủ phiếu lần trước · bỏ rồi bấm Có lại để nghe thêm lần nữa';
  return 'cần ' + need.value + ' phiếu Có' + (isNow.value ? ' để phát lại sau bài này' : '');
});

function rate(s: number) { chat.rateSong(props.m, s === myScore.value ? 0 : s); }
async function vote(y: boolean) {
  const before = yes.value.length;
  chat.voteAgain(props.m, myVote.value === y ? null : y);
  // Whoever casts the deciding "yes" queues the song (the queue update ignores it if already there).
  if (yes.value.length >= need.value && before < need.value && !queued.value) {
    const playing = isNow.value;
    if (await music.again(props.m)) app.toast('Đủ phiếu: "' + song.value.t + '" ' + (playing ? 'sẽ phát lại sau khi hết bài' : 'được phát lại'));
  }
}
const names = (list: { n: string }[]) => list.map((x) => x.n).join(', ');
</script>

<template>
  <div class="song-card" :class="{ gold }" data-test="song-card" :data-v="song.v">
    <span v-if="gold" class="sc-badge" data-test="song-gold">★ Đĩa vàng · 5 sao</span>
    <div class="sc-top">
      <!-- a 5-star song is a gold record: its cover becomes the label, spinning while it plays -->
      <span v-if="gold" class="sc-disc" :class="{ spin: isNow && music.state.play }">
        <img :src="`https://i.ytimg.com/vi/${song.v}/mqdefault.jpg`" alt="" />
      </span>
      <img v-else class="sc-cover" :src="`https://i.ytimg.com/vi/${song.v}/mqdefault.jpg`" alt="" />
      <div class="sc-main">
        <span v-if="tag" class="sc-tag">{{ tag }}</span>
        <a class="sc-title" :href="link" target="_blank" rel="noopener noreferrer" :title="song.t + (song.c ? ' · ' + song.c : '') + ' · mở trên YouTube'" data-test="song-link" @click.stop>{{ song.t }}</a>
      </div>
    </div>

    <div v-if="!mine || rates.length" class="sc-row">
      <span v-if="!mine" class="sc-stars" data-test="song-stars" @mouseleave="hover = 0">
        <button v-for="i in 5" :key="i" :class="{ on: i <= shown }" :title="i + ' sao' + (i === myScore ? ' · bấm lại để bỏ' : '')" :aria-label="i + ' sao'" @mouseenter="hover = i" @click="rate(i)">★</button>
      </span>
      <span v-if="rates.length" class="sc-avg" :title="rates.length + ' lượt: ' + raters" data-test="song-avg">★ {{ avg.toFixed(1) }} <small>({{ rates.length }})</small></span>
    </div>

    <div class="sc-row sc-vote" :title="voteNote">
      <span class="sc-q">Nghe lại?</span>
      <button class="sc-btn" :class="{ on: myVote === true }" :title="(names(yes) || 'Chưa ai') + ' · cần ' + need" data-test="song-yes" @click="vote(true)">Có {{ yes.length }}/{{ need }}</button>
      <button class="sc-btn" :class="{ on: myVote === false }" :title="names(no) || 'Chưa ai'" data-test="song-no" @click="vote(false)">Không<template v-if="no.length"> {{ no.length }}</template></button>
      <small class="sc-muted" :title="voteNote" data-test="song-vote-note">{{ voteShort }}</small>
    </div>
  </div>
</template>
