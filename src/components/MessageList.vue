<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { GROUP_MS } from '@/config';
import { dayKey, dayLabel } from '@/lib/text';
import { identity } from '@/services/identity';
import { useChatStore } from '@/stores/chat';
import type { Message, SeenMark } from '@/types';
import MessageItem from './MessageItem.vue';

const chat = useChatStore();
const scroller = ref<HTMLElement>();
const atBottom = ref(true);
const newBelow = ref(0);

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const shown = computed(() => {
  const q = norm(chat.searchQ.trim());
  return q ? chat.messages.filter((m) => !m.deleted && norm(m.text).includes(q)) : chat.messages;
});

/** Where each reader's "seen" avatar goes: under the newest message they have seen. */
const seenAt = computed(() => {
  const map = new Map<string, SeenMark[]>();
  const list = shown.value;
  for (const s of Object.values(chat.seen)) {
    let target: Message | undefined;
    for (let i = list.length - 1; i >= 0; i--) if (list[i].ts <= s.ts) { target = list[i]; break; }
    if (!target) continue;
    if (!map.has(target.id)) map.set(target.id, []);
    map.get(target.id)!.push(s);
  }
  return map;
});

const rows = computed(() => {
  const list = shown.value;
  const lastMine = [...list].reverse().find((m) => m.uid === identity.uid);
  return list.map((m, i) => {
    const prev = list[i - 1], next = list[i + 1];
    const day = !prev || dayKey(prev.ts) !== dayKey(m.ts);
    const joins = (a?: Message, b?: Message) => !!a && !!b && a.uid === b.uid && b.ts - a.ts < GROUP_MS && dayKey(a.ts) === dayKey(b.ts);
    const first = day || !joins(prev, m);
    const last = !joins(m, next);
    const seenBy = (seenAt.value.get(m.id) || []).filter((s) => s.uid !== m.uid);
    let status: 'sending' | 'sent' | '' = '';
    if (m === lastMine && !m.deleted) status = m.seq ? 'sent' : 'sending';
    return { m, day: day ? dayLabel(m.ts) : '', first, last, seenBy, status };
  });
});

function isNearBottom() {
  const el = scroller.value;
  return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;
}
function toBottom(smooth = false) {
  const el = scroller.value;
  if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  newBelow.value = 0;
}

async function onScroll() {
  atBottom.value = isNearBottom();
  if (atBottom.value) { newBelow.value = 0; chat.markSeen(); }
  const el = scroller.value;
  if (el && el.scrollTop < 150 && chat.hasOlder && !chat.loadingOlder && !chat.searchQ) {
    const h = el.scrollHeight;
    const added = await chat.loadOlder();
    if (added) { await nextTick(); el.scrollTop += el.scrollHeight - h; }
  }
}

// New message at the bottom: follow it if we were at the bottom (or it is mine).
watch(() => {
  const l = chat.messages[chat.messages.length - 1];
  return l ? l.id : '';
}, async (id, old) => {
  if (!id) return;
  const stick = isNearBottom() || chat.messages[chat.messages.length - 1].uid === identity.uid || !old;
  await nextTick();
  if (stick) toBottom(); else newBelow.value++;
});
watch(() => chat.current?.r, async () => { await nextTick(); toBottom(); });
watch(() => chat.searchQ, async (q) => { if (!q) { await nextTick(); toBottom(); } });
// Keep the bottom in view when the panel is resized (info panel, rotation, mobile keyboard).
let ro: ResizeObserver | undefined;
onMounted(() => {
  toBottom();
  ro = new ResizeObserver(() => { if (atBottom.value) toBottom(); });
  if (scroller.value) ro.observe(scroller.value);
});
onBeforeUnmount(() => ro?.disconnect());

function jump(id: string) {
  const el = scroller.value?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1600);
}
defineExpose({ toBottom });
</script>

<template>
  <div ref="scroller" class="messages" data-test="messages" @scroll.passive="onScroll">
    <div v-if="chat.loadingOlder" class="older"><span class="spin" /> Đang tải tin cũ…</div>
    <div v-else-if="chat.hasOlder && !chat.searchQ" class="older"><button class="link-btn" @click="onScroll">Xem tin nhắn cũ hơn</button></div>
    <div v-if="!shown.length" class="empty">
      <template v-if="chat.searchQ">Không tìm thấy tin nhắn nào</template>
      <template v-else><b>Chưa có tin nhắn</b><span>Gửi link mời cho bạn bè rồi bắt đầu trò chuyện</span></template>
    </div>
    <template v-for="row in rows" :key="row.m.id">
      <div v-if="row.day" class="day"><span>{{ row.day }}</span></div>
      <MessageItem :m="row.m" :first="row.first" :last="row.last" :seen-by="row.seenBy" :status="row.status" @jump="jump" />
    </template>
    <button v-if="!atBottom" class="to-bottom" :aria-label="'Xuống cuối'" @click="toBottom(true)">
      <span v-if="newBelow" class="badge">{{ newBelow }}</span>↓
    </button>
  </div>
</template>
