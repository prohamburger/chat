<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { REACTIONS } from '@/config';
import { canModify } from '@/lib/message';
import { stickerUrl } from '@/lib/stickers';
import { fmtTime, isJumboEmoji } from '@/lib/text';
import { identity } from '@/services/identity';
import { imgGet } from '@/services/images';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import type { Message, SeenMark } from '@/types';
import Avatar from './Avatar.vue';
import FileCard from './FileCard.vue';
import Icon from './Icon.vue';
import RichText from './RichText.vue';
import SongCard from './SongCard.vue';
import VoicePlayer from './VoicePlayer.vue';

const props = defineProps<{ m: Message; first: boolean; last: boolean; seenBy: SeenMark[]; status?: 'sending' | 'sent' | 'seen' | '' }>();
const emit = defineEmits<{ jump: [id: string]; active: [id: string | null] }>();
defineExpose({});
const app = useAppStore();
const chat = useChatStore();

const mine = computed(() => props.m.uid === identity.uid);
const jumbo = computed(() => !props.m.st && !props.m.img && !props.m.file && !props.m.voice && !props.m.deleted && isJumboEmoji(props.m.text));
const bare = computed(() => !!props.m.st || jumbo.value);
const editable = computed(() => canModify(props.m, identity.uid));
const myStars = computed(() => props.m.rates?.[identity.uid]?.s || 0);
const textOnly = computed(() => !props.m.st && !props.m.img && !props.m.file && !props.m.voice && !props.m.song);
const imgUrl = computed(() => (props.m.img ? imgGet(props.m.img.i) : undefined));
const imgMissing = computed(() => !!props.m.img && chat.missingImages.has(props.m.img.i));
const imgBox = computed(() => {
  const i = props.m.img;
  if (!i) return {};
  const w = Math.min(280, i.w || 280);
  return { width: w + 'px', aspectRatio: (i.w || 4) + ' / ' + (i.h || 3) };
});
const reactions = computed(() => REACTIONS.map((e) => ({ e, list: props.m.reactions[e] || [] })).filter((x) => x.list.length));
const toolsOpen = ref(false);

function fetchImage(force = false) { if (props.m.img && !imgUrl.value) chat.ensureImage(props.m.img.i, force); }
onMounted(() => fetchImage());
watch(() => props.m.img?.i, () => fetchImage());

function copy() {
  navigator.clipboard?.writeText(props.m.text).then(() => app.toast('Đã chép tin nhắn'), () => app.toast('Không chép được'));
  toolsOpen.value = false;
}
async function recall() {
  toolsOpen.value = false;
  const ok = await app.ask({ title: 'Thu hồi tin nhắn?', text: 'Tin nhắn sẽ bị xoá với mọi người trong phòng.', ok: 'Thu hồi', danger: true, input: false });
  if (ok) chat.recall(props.m);
}
function react(e: string) { chat.toggleReact(props.m, e); toolsOpen.value = false; }
function reply() { chat.setReply(props.m); toolsOpen.value = false; }
function edit() { chat.startEdit(props.m); toolsOpen.value = false; }
function onTap(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('a,button,img,audio')) return;
  if (matchMedia('(hover: none)').matches) toolsOpen.value = !toolsOpen.value;
}
function who(list: { n: string }[]) { return list.map((x) => x.n).join(', '); }
</script>

<template>
  <div class="msg" :class="{ mine, first, last, deleted: m.deleted, tools: toolsOpen }" :data-id="m.id">
    <div class="msg-body">
      <div v-if="first" class="msg-meta"><span class="msg-name">{{ mine ? 'Bạn' : m.name }}</span><span class="msg-time">{{ fmtTime(m.ts) }}</span></div>
      <div class="bubble-row">
        <div class="msg-avatar"><Avatar v-if="first" :name="mine ? app.myName : m.name" :uid="m.uid" :size="40" /></div>
        <div class="bubble" :class="{ bare, jumbo, media: !!m.img && !m.deleted }" @click="onTap">
          <button v-if="m.re && !m.deleted" class="quote" @click.stop="emit('jump', m.re.id)">
            <b>{{ m.re.name }}</b><span>{{ m.re.text }}</span>
          </button>
          <template v-if="m.deleted"><Icon name="undo" :size="16" /><i>Tin nhắn đã thu hồi</i></template>
          <img v-else-if="m.st" class="sticker" :src="stickerUrl(m.st)" alt="sticker" />
          <template v-else-if="m.img">
            <img v-if="imgUrl" class="photo" :src="imgUrl" :style="imgBox" alt="Ảnh" @click.stop="app.lightbox = imgUrl!" />
            <button v-else class="photo ph" :style="imgBox" @click.stop="fetchImage(true)">{{ imgMissing ? 'Ảnh không còn trên máy chủ · thử lại' : 'Đang tải ảnh…' }}</button>
          </template>
          <FileCard v-else-if="m.file" :file="m.file" />
          <VoicePlayer v-else-if="m.voice" :voice="m.voice" />
          <SongCard v-else-if="m.song" :m="m" />
          <span v-else class="text"><RichText :text="m.text" :query="chat.searchQ" /></span>
          <span v-if="m.edited && !m.deleted" class="edited">đã sửa</span>
        </div>
        <div v-if="!m.deleted" class="msg-tools" role="toolbar">
          <!-- a song card is scored with stars instead of emoji reactions (not my own pick) -->
          <template v-if="m.song">
            <button v-for="i in mine ? 0 : 5" :key="i" class="tool star" :class="{ on: i <= myStars }" :title="i + ' sao' + (i === myStars ? ' · bấm lại để bỏ' : '')" :aria-label="'Chấm ' + i + ' sao'" data-test="tool-star" @click="chat.rateSong(m, i === myStars ? 0 : i)">★</button>
          </template>
          <template v-else><button v-for="e in REACTIONS" :key="e" class="tool emoji" :title="'Thả ' + e" @click="react(e)">{{ e }}</button></template>
          <button class="tool" title="Trả lời" aria-label="Trả lời" @click="reply"><Icon name="reply" :size="18" /></button>
          <button v-if="textOnly" class="tool" title="Chép" aria-label="Chép" @click="copy"><Icon name="copy" :size="17" /></button>
          <button v-if="editable && textOnly" class="tool" title="Sửa" aria-label="Sửa" data-test="edit" @click="edit"><Icon name="edit" :size="17" /></button>
          <button v-if="editable" class="tool danger" title="Thu hồi" aria-label="Thu hồi" data-test="recall" @click="recall"><Icon name="trash" :size="17" /></button>
        </div>
      </div>
      <div v-if="reactions.length && !m.song" class="reacts">
        <button v-for="r in reactions" :key="r.e" class="react" :class="{ me: r.list.some((x) => x.u === identity.uid) }" :title="who(r.list)" @click="react(r.e)">
          {{ r.e }}<b>{{ r.list.length }}</b>
        </button>
      </div>
      <div v-if="seenBy.length || status" class="seen-row">
        <span v-if="status && !seenBy.length" class="sent-state">{{ status === 'sending' ? 'Đang gửi…' : 'Đã gửi' }}</span>
        <span v-for="s in seenBy.slice(0, 6)" :key="s.uid" class="seen-av" :title="s.name + ' đã xem'"><Avatar :name="s.name" :uid="s.uid" :size="16" /></span>
        <span v-if="seenBy.length > 6" class="seen-more">+{{ seenBy.length - 6 }}</span>
      </div>
    </div>
  </div>
</template>
