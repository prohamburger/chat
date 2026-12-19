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
const queued = computed(() => music.queued(props.m.id));

function rate(s: number) { chat.rateSong(props.m, s === myScore.value ? 0 : s); }
async function vote(y: boolean) {
  const before = yes.value.length;
  chat.voteAgain(props.m, myVote.value === y ? null : y);
  // Whoever casts the deciding "yes" queues the song (the queue update ignores it if already there).
  if (yes.value.length >= need.value && before < need.value && !queued.value) {
    if (await music.again(props.m)) app.toast('Đủ phiếu: "' + song.value.t + '" được phát lại');
  }
}
const names = (list: { n: string }[]) => list.map((x) => x.n).join(', ');
</script>

<template>
  <div class="song-card" data-test="song-card" :data-v="song.v">
    <div class="sc-top">
      <img class="sc-cover" :src="`https://i.ytimg.com/vi/${song.v}/mqdefault.jpg`" alt="" />
      <div class="sc-main">
        <span class="sc-tag">{{ isNow ? '▶ Đang phát' : queued ? '⏳ Trong hàng đợi' : '♪ Đã chọn bài' }}</span>
        <b class="sc-title" :title="song.t">{{ song.t }}</b>
        <small v-if="song.c" class="sc-ch">{{ song.c }}</small>
      </div>
    </div>

    <div class="sc-row">
      <span v-if="!mine" class="sc-stars" data-test="song-stars" @mouseleave="hover = 0">
        <button v-for="i in 5" :key="i" :class="{ on: i <= shown }" :title="i + ' sao' + (i === myScore ? ' · bấm lại để bỏ' : '')" :aria-label="i + ' sao'" @mouseenter="hover = i" @click="rate(i)">★</button>
      </span>
      <span v-else class="sc-muted">Bài bạn chọn</span>
      <span v-if="rates.length" class="sc-avg" :title="raters" data-test="song-avg">★ {{ avg.toFixed(1) }} <small>({{ rates.length }} lượt)</small></span>
      <small v-else class="sc-muted" data-test="song-avg">Chưa có điểm</small>
    </div>

    <div class="sc-row sc-vote">
      <span class="sc-q">Nghe lại?</span>
      <button class="sc-btn" :class="{ on: myVote === true }" :title="names(yes) || 'Chưa ai'" data-test="song-yes" @click="vote(true)">Có · {{ yes.length }}</button>
      <button class="sc-btn" :class="{ on: myVote === false }" :title="names(no) || 'Chưa ai'" data-test="song-no" @click="vote(false)">Không · {{ no.length }}</button>
      <small class="sc-muted">{{ queued ? 'đã vào hàng đợi' : 'cần ' + need + ' phiếu Có' }}</small>
    </div>
  </div>
</template>
