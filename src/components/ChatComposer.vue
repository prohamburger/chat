<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { VOICE_MAX_SEC } from '@/config';
import { fmtDuration } from '@/lib/text';
import { identity } from '@/services/identity';
import { canRecord, startRecording, type Recorder } from '@/services/recorder';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import EmojiPicker from './EmojiPicker.vue';
import Icon from './Icon.vue';

const app = useAppStore();
const chat = useChatStore();
const text = ref('');
const box = ref<HTMLTextAreaElement>();
const fileInput = ref<HTMLInputElement>();
const pickerOpen = ref(false);
const rec = ref<Recorder | null>(null);
const recSec = ref(0);
let recTimer: ReturnType<typeof setInterval> | undefined;

const bar = computed(() => {
  if (chat.editing) return { kind: 'edit', title: 'Sửa tin nhắn', text: chat.editing.text };
  if (chat.replyTo) return { kind: 'reply', title: 'Trả lời ' + chat.replyTo.name, text: chat.replyTo.text };
  return null;
});

function autosize() {
  const el = box.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 160) + 'px';
}
watch(text, () => nextTick(autosize));
watch(() => chat.editing, async (m) => {
  if (m) { text.value = m.text; await nextTick(); box.value?.focus(); }
});
watch(() => chat.replyTo, async (r) => { if (r) { await nextTick(); box.value?.focus(); } });
watch(() => chat.current?.r, () => { text.value = ''; clearPending(); stopRec(false); });

const typingLine = computed(() => {
  const n = chat.typingNames;
  if (!n.length) return '';
  return (n.length > 2 ? n.slice(0, 2).join(', ') + ' và ' + (n.length - 2) + ' người khác' : n.join(' và ')) + ' đang soạn tin…';
});

/* Pasted files wait above the input until the message is sent. */
const pending = ref<{ file: File; url: string }[]>([]);
function unpend(i: number) { URL.revokeObjectURL(pending.value[i].url); pending.value.splice(i, 1); }
function clearPending() { pending.value.forEach((p) => URL.revokeObjectURL(p.url)); pending.value = []; }
const canSend = computed(() => !!text.value.trim() || (!chat.editing && pending.value.length > 0));

async function send() {
  const t = text.value;
  if (!canSend.value) return;
  text.value = '';
  pickerOpen.value = false;
  if (pending.value.length && !chat.editing) {
    const files = pending.value.map((p) => p.file);
    clearPending();
    chat.sendAttachments(files);
  }
  if (t.trim()) await chat.sendText(t);
  box.value?.focus();
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); return; }
  if (e.key === 'Escape') { cancelBar(); pickerOpen.value = false; return; }
  if (e.key === 'ArrowUp' && !text.value) {
    const mine = [...chat.messages].reverse().find((m) => m.uid === identity.uid && !m.deleted && !m.st && !m.img && !m.file && !m.voice && !m.song);
    if (mine) { e.preventDefault(); chat.startEdit(mine); }
  }
}
function onInput() { chat.sendTyping(!!text.value.trim()); }

function cancelBar() {
  if (chat.editing) text.value = '';
  chat.editing = null;
  chat.replyTo = null;
}

function insertEmoji(e: string) {
  const el = box.value;
  if (!el) { text.value += e; return; }
  const s = el.selectionStart ?? text.value.length, end = el.selectionEnd ?? s;
  text.value = text.value.slice(0, s) + e + text.value.slice(end);
  nextTick(() => { el.focus(); el.setSelectionRange(s + e.length, s + e.length); });
}
function sendSticker(id: string) { pickerOpen.value = false; chat.sendSticker(id); }

function onPaste(e: ClipboardEvent) {
  const files = [...(e.clipboardData?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  for (const file of files.slice(0, 10 - pending.value.length)) pending.value.push({ file, url: file.type.startsWith('image/') ? URL.createObjectURL(file) : '' });
}
function pick() { fileInput.value?.click(); }
function onFiles() {
  const f = fileInput.value?.files;
  if (f?.length) chat.sendAttachments([...f]);
  if (fileInput.value) fileInput.value.value = '';
}

async function startRec() {
  if (!canRecord()) return app.toast('Trình duyệt này không ghi âm được');
  try {
    rec.value = await startRecording();
  } catch (e) {
    console.warn(e);
    return app.toast('Không mở được micro – hãy cho phép quyền micro');
  }
  recSec.value = 0;
  recTimer = setInterval(() => {
    recSec.value = (Date.now() - rec.value!.startedAt) / 1000;
    if (recSec.value >= VOICE_MAX_SEC) stopRec(true);
  }, 200);
}
async function stopRec(send: boolean) {
  clearInterval(recTimer);
  const r = rec.value;
  rec.value = null;
  if (!r) return;
  if (!send) return r.cancel();
  const out = await r.stop();
  if (out) chat.sendVoice(out);
}
onBeforeUnmount(() => { stopRec(false); clearPending(); });

function onBlur() { setTimeout(() => chat.sendTyping(false), 0); }
/** Put a ready-made phrase in the box (quick replies), keeping the caret at its end. */
function insert(t: string) { text.value = t; box.value?.focus(); }
defineExpose({ focus: () => box.value?.focus(), pick, startRec, toggleEmoji: () => { pickerOpen.value = !pickerOpen.value; }, send, insert });
</script>

<template>
  <div class="composer-wrap">
    <div v-if="typingLine" class="typing-line" data-test="typing-line" aria-live="polite"><i class="dots"><b /><b /><b /></i>{{ typingLine }}</div>
    <div v-if="chat.uploads.length" class="uploads">
      <div v-for="u in chat.uploads" :key="u.id" class="upload"><span>{{ u.name }}</span><i :style="{ width: Math.round(u.progress * 100) + '%' }" /></div>
    </div>
    <div v-if="bar" class="compose-bar" :class="bar.kind">
      <Icon :name="bar.kind === 'edit' ? 'edit' : 'reply'" :size="18" />
      <div><b>{{ bar.title }}</b><span>{{ bar.text }}</span></div>
      <button class="icon-btn sm" title="Huỷ" aria-label="Huỷ" @click="cancelBar"><Icon name="close" :size="18" /></button>
    </div>
    <div v-if="pending.length" class="pending" data-test="pending">
      <div v-for="(p, i) in pending" :key="p.url + i" class="pending-item">
        <img v-if="p.url" :src="p.url" alt="" />
        <span v-else class="pending-file">{{ p.file.name || 'tệp' }}</span>
        <button type="button" title="Bỏ" aria-label="Bỏ" @click="unpend(i)"><Icon name="close" :size="14" /></button>
      </div>
    </div>
    <EmojiPicker v-if="pickerOpen" @emoji="insertEmoji" @sticker="sendSticker" />
    <div v-if="rec" class="composer recording">
      <button class="icon-btn" title="Huỷ ghi âm" aria-label="Huỷ ghi âm" @click="stopRec(false)"><Icon name="trash" /></button>
      <span class="rec-dot" /><span class="rec-time">{{ fmtDuration(recSec) }}</span>
      <span class="rec-hint">Đang ghi âm… (tối đa {{ VOICE_MAX_SEC / 60 }} phút)</span>
      <button class="send" title="Gửi tin nhắn thoại" aria-label="Gửi tin nhắn thoại" data-test="rec-send" @click="stopRec(true)"><Icon name="send" :size="20" /></button>
    </div>
    <form v-else class="composer" @submit.prevent="send">
      <button type="button" class="icon-btn" :class="{ on: pickerOpen }" title="Emoji và sticker" aria-label="Emoji và sticker" data-test="emoji" @click="pickerOpen = !pickerOpen"><Icon name="emoji" /></button>
      <textarea ref="box" v-model="text" rows="1" maxlength="4000" placeholder="Nhập tin nhắn…" aria-label="Nhập tin nhắn" data-test="input"
        @keydown="onKey" @input="onInput" @paste="onPaste" @blur="onBlur" @focus="pickerOpen = false" />
      <button type="button" class="icon-btn" title="Gửi tệp hoặc ảnh" aria-label="Gửi tệp hoặc ảnh" data-test="attach" @click="pick"><Icon name="attach" /></button>
      <button v-if="!canSend" type="button" class="icon-btn" title="Ghi âm tin nhắn thoại" aria-label="Ghi âm" data-test="mic" @click="startRec"><Icon name="mic" /></button>
      <span class="divider" />
      <button type="submit" class="send" :disabled="!canSend" :title="chat.editing ? 'Lưu' : 'Gửi'" :aria-label="chat.editing ? 'Lưu' : 'Gửi'" data-test="send">
        <Icon :name="chat.editing ? 'check' : 'send'" :size="20" />
      </button>
      <input ref="fileInput" type="file" multiple hidden data-test="file" @change="onFiles" />
    </form>
  </div>
</template>
