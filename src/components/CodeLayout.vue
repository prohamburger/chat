<script setup lang="ts">
/**
 * Code-editor skin: menu bar with the chat's commands, activity bar + side bar
 * (rooms as files, search, friends, skins as extensions), the room open in an
 * editor (one message per line, line numbers, minimap), a terminal panel that
 * is the message input, and a status bar. Buttons without a chat meaning are decoration.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { REACTIONS } from '@/config';
import { canModify, msgPreview } from '@/lib/message';
import { stickerUrl } from '@/lib/stickers';
import { dayKey, dayLabel, fmtTime } from '@/lib/text';
import type { Message, Room } from '@/types';
import { identity } from '@/services/identity';
import { imgGet } from '@/services/images';
import { setSoundOn, soundOn } from '@/services/sound';
import { useAccountStore } from '@/stores/account';
import { SKINS, useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import { useJoinStore } from '@/stores/join';
import Avatar from './Avatar.vue';
import ChatComposer from './ChatComposer.vue';
import FileCard from './FileCard.vue';
import FriendsPanel from './FriendsPanel.vue';
import Icon from './Icon.vue';
import InfoPanel from './InfoPanel.vue';
import MusicMark from './MusicMark.vue';
import MusicMini from './MusicMini.vue';
import RichText from './RichText.vue';
import SongCard from './SongCard.vue';
import VoicePlayer from './VoicePlayer.vue';

const app = useAppStore();
const chat = useChatStore();
const account = useAccountStore();
const join = useJoinStore();
const emit = defineEmits<{ open: [room: Room]; create: []; remove: [room: Room]; rename: []; renameMe: []; invite: [] }>();

type View = 'explorer' | 'search' | 'friends' | 'extensions';
const view = ref<View | null>('explorer');
function activity(v: View) { view.value = view.value === v ? null : v; }
const secondary = ref(false); // room info on the right
const panelOpen = ref(true);
const panelTab = ref<'terminal' | 'output' | 'problems'>('terminal');
const composer = ref<InstanceType<typeof ChatComposer>>();
const editor = ref<HTMLElement>();
const sound = ref(soundOn());
function toggleSound() { sound.value = !sound.value; setSoundOn(sound.value); }

/* ---- menu bar ---- */
type Item = { label: string; key?: string; run?: () => void; off?: boolean } | '-';
const menuOpen = ref<string | null>(null);
function decor() { app.toast('Mục này chỉ để trang trí'); }
const MENUS = computed<Record<string, Item[]>>(() => ({
  File: [
    { label: 'New Room', key: 'Ctrl+N', run: () => emit('create') },
    { label: 'Open Room…', key: 'Ctrl+O', run: () => { view.value = 'explorer'; } },
    { label: 'Rename Room', key: 'F2', run: () => emit('rename') },
    '-',
    { label: 'Copy Invite Link', run: () => emit('invite') },
    { label: 'Delete Room', run: () => chat.current && emit('remove', chat.current) },
    '-',
    { label: account.user ? 'Account…' : 'Sign In…', run: () => { if (account.user) account.accountOpen = true; else account.loginOpen = 'login'; } },
    { label: 'Change Display Name…', run: () => (account.user ? (account.accountOpen = true) : emit('renameMe')) },
    '-',
    { label: 'Auto Save', key: '✓', run: () => app.toast('Tin nhắn được lưu tự động') },
    { label: 'Switch to Basic Theme', run: () => app.setSkin('basic') },
  ],
  Edit: [
    { label: 'Reply to Line', key: 'R', run: reply, off: !selMsg.value },
    { label: 'Edit Line', key: 'F2', run: edit, off: !canEdit.value },
    { label: 'Unsend Line', key: 'Delete', run: recall, off: !canRecall.value },
    '-',
    { label: 'Copy Line', key: 'Ctrl+C', run: copy, off: !selMsg.value },
    { label: 'Undo', key: 'Ctrl+Z', run: decor },
    '-',
    { label: 'Find', key: 'Ctrl+F', run: () => { view.value = 'search'; focusSearch(); } },
  ],
  Selection: [{ label: 'Select All', key: 'Ctrl+A', run: decor }, { label: 'Expand Selection', run: decor }, { label: 'Add Cursor Above', run: decor }],
  View: [
    { label: 'Explorer', key: 'Ctrl+Shift+E', run: () => { view.value = 'explorer'; } },
    { label: 'Search', key: 'Ctrl+Shift+F', run: () => { view.value = 'search'; focusSearch(); } },
    { label: 'Friends', run: () => { view.value = 'friends'; } },
    { label: 'Extensions (Themes)', key: 'Ctrl+Shift+X', run: () => { view.value = 'extensions'; } },
    '-',
    { label: (secondary.value ? 'Hide' : 'Show') + ' Room Info', run: () => { secondary.value = !secondary.value; } },
    { label: (panelOpen.value ? 'Hide' : 'Show') + ' Terminal', key: 'Ctrl+`', run: () => { panelOpen.value = !panelOpen.value; } },
  ],
  Go: app.rooms.slice(0, 12).map((x) => ({ label: x.name, run: () => emit('open', x) })),
  Run: [{ label: 'Send Message', key: 'Enter', run: () => composer.value?.send() }, { label: 'Start Debugging', key: 'F5', run: decor }],
  Terminal: [
    { label: 'New Terminal', run: () => { panelOpen.value = true; panelTab.value = 'terminal'; nextTick(() => composer.value?.focus()); } },
    { label: 'Send File…', run: () => composer.value?.pick() },
    { label: 'Record Voice Message', run: () => composer.value?.startRec() },
    { label: 'Emoji & Stickers', run: () => composer.value?.toggleEmoji() },
  ],
  Help: [
    { label: (app.pushOn ? 'Disable' : 'Enable') + ' Push Notifications', run: () => app.togglePush(chat.bus) },
    { label: (sound.value ? 'Mute' : 'Unmute') + ' Message Sound', run: toggleSound },
    { label: 'About', run: () => app.toast('Chat nhanh · tin nhắn mã hoá đầu-cuối') },
  ],
}));
function run(it: Item) { if (it === '-' || it.off) return; menuOpen.value = null; it.run?.(); }
const closeMenu = () => { menuOpen.value = null; };
onMounted(() => addEventListener('click', closeMenu));
onUnmounted(() => removeEventListener('click', closeMenu));

/* ---- editor: one message per line ---- */
const msgs = computed(() => chat.messages);
/* A run of messages by one person becomes one block of code (an array, a function, a log group…);
   a lone message is a single statement. Code lines (block open/close) belong to the run's author. */
type Line =
  | { kind: 'day'; text: string }
  | { kind: 'code'; m: Message; toks: Tok[]; text: string; first: boolean }
  | { kind: 'msg'; m: Message; i: number; pre: Tok[]; post: Tok[]; first: boolean; inner: boolean };
const lines = computed<Line[]>(() => {
  const out: Line[] = [];
  const list = msgs.value;
  let i = 0;
  while (i < list.length) {
    const m = list[i];
    if (i === 0 || dayKey(list[i - 1].ts) !== dayKey(m.ts)) out.push({ kind: 'day', text: dayLabel(m.ts) });
    let j = i + 1;
    while (j < list.length && list[j].uid === m.uid && dayKey(list[j].ts) === dayKey(m.ts) && list[j].ts - list[j - 1].ts <= 10 * 60_000) j++;
    const w = ident(m);
    if (j - i === 1) {
      const [pre, post] = SHAPES[hash(m.id) % SHAPES.length](w, out.length + 1);
      out.push({ kind: 'msg', m, i, pre, post, first: true, inner: false });
    } else {
      const b = BLOCKS[hash(m.id) % BLOCKS.length](w);
      const code = (toks: Tok[], first: boolean, by = m): Line => ({ kind: 'code', m: by, toks, text: toks.map((t) => t[1]).join(''), first });
      out.push(code(b.open, true));
      for (let k = i; k < j; k++) out.push({ kind: 'msg', m: list[k], i: k, pre: b.pre, post: b.post, first: false, inner: true });
      out.push(code(b.close, false, list[j - 1]));
    }
    i = j;
  }
  return out;
});
/** One colour per person in this room, in order of first appearance (no two alike up to 8 people). */
const BLAME = ['#4fc1ff', '#f5a623', '#89d185', '#c586c0', '#f14c4c', '#4ec9b0', '#dcdcaa', '#ce9178'];
const authorColor = computed(() => {
  const map = new Map<string, string>([[identity.uid, BLAME[0]]]);
  for (const m of msgs.value) if (!map.has(m.uid)) map.set(m.uid, BLAME[map.size % BLAME.length]);
  return map;
});
/* Blame gutter like a git blame view: a "commit" is one person's messages within the same minute.
   Its first line names it (avatar, author, how long ago); every line gets a heat mark by age. */
function hunkStart(n: number) {
  const cur = lines.value[n], prev = lines.value[n - 1];
  if (cur.kind === 'day') return false;
  return !prev || prev.kind === 'day' || prev.m.uid !== cur.m.uid || Math.floor(prev.m.ts / 60_000) !== Math.floor(cur.m.ts / 60_000);
}
function ago(ts: number) {
  const s = (Date.now() - ts) / 1000;
  const n = (v: number, u: string) => { const k = Math.floor(v); return `${k} ${u}${k > 1 ? 's' : ''} ago`; };
  if (s < 60) return 'just now';
  if (s < 3600) return n(s / 60, 'minute');
  if (s < 86400) return n(s / 3600, 'hour');
  if (s < 30 * 86400) return n(s / 86400, 'day');
  return new Date(ts).toLocaleDateString('en-GB');
}
const heat = (ts: number) => {
  const h = (Date.now() - ts) / 3600_000;
  return h < 1 ? '#f0883e' : h < 24 ? '#c9803f' : h < 24 * 7 ? '#8a6d4a' : '#5a5a5a';
};
const selId = ref<string | null>(null);
const selMsg = computed(() => msgs.value.find((m) => m.id === selId.value) || null);
const selLine = computed(() => lines.value.findIndex((l) => l.kind === 'msg' && l.m.id === selId.value) + 1);
const mine = (m: Message) => m.uid === identity.uid;
const handle = (m: Message) => (mine(m) ? 'bạn' : m.name);
/* Each message is shown as one statement; the shape is picked from its id so it never changes. */
/** Token: k keyword, v variable, w the sender's name, f function, p punctuation, s string, n number. */
type Tok = [cls: 'k' | 'v' | 'w' | 'f' | 'p' | 's' | 'n', text: string];
function hash(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}
/** A valid identifier from a display name: "Bình Trần" → "binhTran", me → "me". */
function ident(m: Message): string {
  if (mine(m)) return 'me';
  const words = m.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').split(/[^A-Za-z0-9]+/).filter(Boolean);
  const id = words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('') || 'user';
  return /^\d/.test(id) ? '_' + id : id;
}
/** A lone message: one statement around its string. */
const SHAPES: ((w: string, n: number) => [Tok[], Tok[]])[] = [
  (w) => [[['w', w], ['p', '.'], ['f', 'say'], ['p', '(']], [['p', ');']]],
  (w) => [[['k', 'await '], ['v', 'chat'], ['p', '.'], ['f', 'send'], ['p', '('], ['w', w], ['p', ', ']], [['p', ');']]],
  (w) => [[['v', 'log'], ['p', '.'], ['f', 'info'], ['p', '('], ['w', w], ['p', ', ']], [['p', ');']]],
  (w) => [[['k', 'return '], ['w', w], ['p', '.'], ['f', 'reply'], ['p', '(']], [['p', ');']]],
  (w, n) => [[['v', 'thread'], ['p', '['], ['n', String(n)], ['p', '] = '], ['w', w], ['p', '.'], ['f', 'post'], ['p', '(']], [['p', ');']]],
  (w) => [[['f', 'emit'], ['p', '('], ['s', "'message'"], ['p', ', { '], ['v', 'from'], ['p', ': '], ['w', w], ['p', ', '], ['v', 'text'], ['p', ': ']], [['p', ' });']]],
];
/** A run of messages by one person: a block opened once, one line per message, closed once. */
type Block = { open: Tok[]; pre: Tok[]; post: Tok[]; close: Tok[] };
const IN: Tok = ['p', '  '];
const BLOCKS: ((w: string) => Block)[] = [
  (w) => ({ open: [['k', 'await '], ['v', 'chat'], ['p', '.'], ['f', 'sendAll'], ['p', '('], ['w', w], ['p', ', [']], pre: [IN], post: [['p', ',']], close: [['p', ']);']] }),
  (w) => ({ open: [['k', 'export const '], ['v', w + 'Notes'], ['p', ' = [']], pre: [IN], post: [['p', ',']], close: [['p', '];']] }),
  (w) => ({ open: [['k', 'function '], ['f', w + 'Says'], ['p', '() {']], pre: [IN, ['w', w], ['p', '.'], ['f', 'say'], ['p', '(']], post: [['p', ');']], close: [['p', '}']] }),
  (w) => ({ open: [['v', 'log'], ['p', '.'], ['f', 'group'], ['p', '('], ['w', w], ['p', ', () => {']], pre: [IN, ['v', 'log'], ['p', '.'], ['f', 'info'], ['p', '(']], post: [['p', ');']], close: [['p', '});']] }),
  (w) => ({ open: [['v', 'queue'], ['p', '.'], ['f', 'push'], ['p', '(']], pre: [IN, ['p', '{ '], ['v', 'by'], ['p', ': '], ['w', w], ['p', ', '], ['v', 'body'], ['p', ': ']], post: [['p', ' },']], close: [['p', ');']] }),
  (w) => ({ open: [['k', 'for await '], ['p', '('], ['k', 'const '], ['v', 'line'], ['k', ' of '], ['p', '[']], pre: [IN], post: [['p', ',']], close: [['p', ']) '], ['w', w], ['p', '.'], ['f', 'send'], ['p', '('], ['v', 'line'], ['p', ');']] }),
];
const tokClass = (t: Tok, m: Message) => 'tk-' + t[0] + (t[0] === 'w' && mine(m) ? ' tk-me' : '');
/** A string literal that stays valid: "…" with \" inside, or a `template` for several lines. */
const quote = (t: string) => (t.includes('\n') ? '`' : '"');
const escaped = (t: string) => (t.includes('\n') ? t.replace(/[`\\]/g, '\\$&') : t.replace(/["\\]/g, '\\$&'));
const reacts = (m: Message) => REACTIONS.filter((e) => m.reactions[e]?.length).map((e) => e + m.reactions[e].length).join(' ');
watch(() => msgs.value.map((m) => m.img?.i).filter(Boolean).join(), () => { for (const m of msgs.value) if (m.img && !imgGet(m.img.i)) chat.ensureImage(m.img.i); }, { immediate: true });

function nearBottom() { const e = editor.value; return !e || e.scrollHeight - e.scrollTop - e.clientHeight < 160; }
async function toBottom() { await nextTick(); const e = editor.value; if (e) e.scrollTop = e.scrollHeight; }
watch(() => msgs.value.length, (n, o) => { if (!o || nearBottom()) toBottom(); });
watch(() => chat.current?.r, () => { selId.value = null; toBottom(); });
onMounted(toBottom);
async function onScroll() {
  const e = editor.value;
  if (!e || e.scrollTop > 40 || !chat.hasOlder || chat.loadingOlder) return;
  const h = e.scrollHeight;
  if (await chat.loadOlder()) { await nextTick(); e.scrollTop = e.scrollHeight - h; }
}

/* ---- actions ---- */
const canEdit = computed(() => !!selMsg.value && canModify(selMsg.value, identity.uid) && !selMsg.value.st && !selMsg.value.img && !selMsg.value.file && !selMsg.value.voice);
const canRecall = computed(() => !!selMsg.value && canModify(selMsg.value, identity.uid));
function pick(m: Message) { selId.value = m.id; }
function reply(m?: Message) { const t = m || selMsg.value; if (t && !t.deleted) { chat.setReply(t); composer.value?.focus(); } }
function edit(m?: Message) { if (m) selId.value = m.id; if (canEdit.value && selMsg.value) { chat.startEdit(selMsg.value); composer.value?.focus(); } }
async function recall(m?: Message) {
  if (m) selId.value = m.id;
  const t = selMsg.value;
  if (!t || !canRecall.value) return;
  if (await app.ask({ title: 'Thu hồi tin nhắn?', text: 'Tin nhắn sẽ bị xoá với mọi người trong phòng.', ok: 'Thu hồi', danger: true, input: false })) chat.recall(t);
}
function copy() { const t = selMsg.value; if (t) navigator.clipboard?.writeText(t.text).then(() => app.toast('Đã chép dòng ' + selLine.value), () => {}); }
function onKey(e: KeyboardEvent) {
  const ids = msgs.value.map((m) => m.id);
  const i = selId.value ? ids.indexOf(selId.value) : ids.length;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    const n = Math.min(ids.length - 1, Math.max(0, i + (e.key === 'ArrowUp' ? -1 : 1)));
    selId.value = ids[n] || null;
    nextTick(() => editor.value?.querySelector('.vs-line.sel')?.scrollIntoView({ block: 'nearest' }));
  } else if (e.key === 'F2') { e.preventDefault(); edit(); } else if (e.key === 'Delete') recall();
  else if (e.key === 'Enter' || e.key === 'r') { e.preventDefault(); reply(); } else if ((e.ctrlKey || e.metaKey) && e.key === 'c') copy();
}

/* ---- side bar ---- */
const searchBox = ref<HTMLInputElement>();
function focusSearch() { nextTick(() => searchBox.value?.focus()); }
const results = computed(() => {
  const q = chat.searchQ.trim().toLowerCase();
  return q ? msgs.value.filter((m) => !m.deleted && m.text.toLowerCase().includes(q)).slice(-50).reverse() : [];
});
function jump(m: Message) { selId.value = m.id; nextTick(() => editor.value?.querySelector('.vs-line.sel')?.scrollIntoView({ block: 'center' })); }
const fileName = (x: Room) => x.name.toLowerCase().replace(/\s+/g, '-') + (x.dm ? '.dm' : '.chat');
const tabs = computed(() => [...app.rooms].filter((x) => x.t || x.r === chat.current?.r).sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, 6));
const waiting = computed(() => join.requests.length);
const prompt = computed(() => (app.myName || 'guest').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, '') + '@chat-nhanh:~/' + (chat.current ? fileName(chat.current) : '') + '$');
const typingLine = computed(() => (chat.typingNames.length ? chat.typingNames.join(', ') + (chat.typingNames.length > 1 ? ' are' : ' is') + ' typing…' : ''));
</script>

<template>
  <div class="vs" @keydown.ctrl.shift.f.prevent="view = 'search'; focusSearch()">
    <!-- title / menu bar -->
    <header class="vs-title">
      <span class="vs-logo">⟨/⟩</span>
      <nav class="vs-menus" @click.stop>
        <div v-for="(items, name) in MENUS" :key="name" class="vs-menu">
          <button :class="{ on: menuOpen === name }" :data-menu="name" @click="menuOpen = menuOpen === name ? null : name" @mouseenter="menuOpen && (menuOpen = name)">{{ name }}</button>
          <div v-if="menuOpen === name" class="vs-drop">
            <template v-for="(it, k) in items" :key="k">
              <hr v-if="it === '-'" />
              <button v-else :class="{ off: it.off }" :data-item="it.label" @click="run(it)"><span>{{ it.label }}</span><kbd v-if="it.key">{{ it.key }}</kbd></button>
            </template>
            <p v-if="!items.length" class="vs-empty">No rooms yet</p>
          </div>
        </div>
      </nav>
      <div class="vs-center">
        <span>←</span><span>→</span>
        <label class="vs-cmd"><span>🔍</span><input v-model="chat.searchQ" :placeholder="chat.current ? chat.current.name : 'chat-nhanh'" aria-label="Search messages" @focus="view = 'search'" /></label>
      </div>
      <div class="vs-layout"><button title="Toggle Primary Side Bar" @click="view = view ? null : 'explorer'">▯</button><button title="Toggle Panel" @click="panelOpen = !panelOpen">▭</button><button title="Toggle Room Info" @click="secondary = !secondary">▯</button></div>
      <div class="vs-win"><span>—</span><span>☐</span><span>✕</span></div>
    </header>

    <div class="vs-body">
      <!-- activity bar -->
      <nav class="vs-act">
        <button :class="{ on: view === 'explorer' }" title="Explorer (Ctrl+Shift+E)" data-test="vs-explorer" @click="activity('explorer')">🗎<b v-if="Object.keys(app.unread).length" class="vs-badge">{{ Object.values(app.unread).reduce((a, b) => a + b, 0) }}</b></button>
        <button :class="{ on: view === 'search' }" title="Search (Ctrl+Shift+F)" @click="activity('search'); focusSearch()">⌕</button>
        <button :class="{ on: view === 'friends' }" title="Friends" @click="activity('friends')">⑂<b v-if="account.incoming.length" class="vs-badge">{{ account.incoming.length }}</b></button>
        <button title="Run and Debug" @click="decor">▷</button>
        <button :class="{ on: view === 'extensions' }" title="Extensions (Ctrl+Shift+X)" data-test="vs-extensions" @click="activity('extensions')">⊞</button>
        <span class="vs-grow" />
        <button :title="account.user ? 'Accounts' : 'Sign In'" @click="account.user ? (account.accountOpen = true) : (account.loginOpen = 'login')">👤</button>
        <button title="Manage: Room Info" @click="secondary = !secondary">⚙<b v-if="waiting" class="vs-badge">{{ waiting }}</b></button>
      </nav>

      <!-- primary side bar -->
      <aside v-if="view" class="vs-side">
        <template v-if="view === 'explorer'">
          <div class="vs-side-title">EXPLORER<span>···</span></div>
          <div class="vs-sec"><span>⌄ CHAT-NHANH</span><span class="vs-sec-act"><button title="New Room" data-test="new-room" @click="emit('create')">🗋+</button><button title="Copy Invite Link" @click="emit('invite')">🔗</button></span></div>
          <ul class="vs-tree">
            <li class="vs-folder">⌄ 📁 rooms</li>
            <li v-for="x in app.rooms.filter((y) => !y.dm)" :key="x.r" class="vs-file" :class="{ on: chat.current?.r === x.r, mod: app.unread[x.r] }" :data-room="x.r" @click="emit('open', x)" @dblclick="chat.current?.r === x.r && emit('rename')">
              <i class="vs-fi">{ }</i><span>{{ fileName(x) }}</span><MusicMark :r="x.r" /><b v-if="app.unread[x.r]">{{ app.unread[x.r] }}</b>
            </li>
            <li class="vs-folder">⌄ 📁 direct</li>
            <li v-for="x in app.rooms.filter((y) => y.dm)" :key="x.r" class="vs-file" :class="{ on: chat.current?.r === x.r, mod: app.unread[x.r] }" :data-room="x.r" @click="emit('open', x)">
              <i class="vs-fi dm">@</i><span>{{ fileName(x) }}</span><MusicMark :r="x.r" /><b v-if="app.unread[x.r]">{{ app.unread[x.r] }}</b>
            </li>
          </ul>
          <div class="vs-sec"><span>⌄ OUTLINE: ONLINE ({{ chat.onlineCount }})</span></div>
          <ul class="vs-tree">
            <li class="vs-file"><i class="vs-fi on">●</i><span>{{ app.myName }} (you)</span></li>
            <li v-for="p in chat.people" :key="p.uid" class="vs-file"><i class="vs-fi on">●</i><span>{{ p.name }}</span></li>
          </ul>
        </template>
        <template v-else-if="view === 'search'">
          <div class="vs-side-title">SEARCH</div>
          <div class="vs-search"><input ref="searchBox" v-model="chat.searchQ" placeholder="Search" aria-label="Search" /><span>Aa</span><span>.*</span></div>
          <p v-if="chat.searchQ" class="vs-muted">{{ results.length }} result{{ results.length === 1 ? '' : 's' }} in {{ chat.current ? fileName(chat.current) : '' }}</p>
          <ul class="vs-results"><li v-for="m in results" :key="m.id" @click="jump(m)"><b>{{ handle(m) }}</b> <RichText :text="m.text.slice(0, 120)" :query="chat.searchQ" /></li></ul>
        </template>
        <template v-else-if="view === 'friends'">
          <div class="vs-side-title">FRIENDS</div>
          <FriendsPanel @open="(r) => emit('open', r)" />
        </template>
        <template v-else>
          <div class="vs-side-title">EXTENSIONS: THEMES</div>
          <ul class="vs-ext">
            <li v-for="s in SKINS" :key="s.id">
              <span class="vs-ext-ic" :style="{ background: `linear-gradient(135deg, ${s.colors[0]} 50%, ${s.colors[1]} 50%)` }" />
              <div><b>{{ s.name }}</b><small>Chat nhanh · theme</small></div>
              <button :class="{ on: app.skin === s.id }" :data-skin-id="s.id" @click="app.setSkin(s.id)">{{ app.skin === s.id ? 'Active' : 'Use' }}</button>
            </li>
          </ul>
        </template>
      </aside>

      <!-- editor + panel -->
      <main class="vs-main">
        <div class="vs-tabs">
          <button v-for="x in tabs" :key="x.r" class="vs-tab" :class="{ on: chat.current?.r === x.r }" @click="emit('open', x)">
            <i class="vs-fi">{{ x.dm ? '@' : '{ }' }}</i>{{ fileName(x) }}<b v-if="app.unread[x.r]" class="vs-dot">●</b>
          </button>
        </div>
        <div class="vs-crumbs">chat-nhanh › {{ chat.current?.dm ? 'direct' : 'rooms' }} › {{ chat.current ? fileName(chat.current) : '' }}<template v-if="selMsg"> › line {{ selLine }}</template></div>
        <div class="vs-editor-wrap">
          <div ref="editor" class="vs-editor" tabindex="0" data-test="messages" @scroll.passive="onScroll" @keydown="onKey">
            <div v-if="chat.hasOlder" class="vs-line vs-older"><span class="vs-gb" /><span class="ln" /><code class="tk-c">{{ chat.loadingOlder ? '// loading older messages…' : '// scroll up to load older messages' }}</code></div>
            <template v-for="(l, n) in lines" :key="l.kind === 'msg' ? l.m.id : 'd' + n">
              <div v-if="l.kind === 'day'" class="vs-line"><span class="vs-gb" /><span class="ln">{{ n + 1 }}</span><code class="tk-c">// ── {{ l.text }} ──</code></div>
              <div v-else-if="l.kind === 'code'" class="vs-line">
                <span class="vs-gb" :class="{ first: hunkStart(n) && n > 0 }" :style="{ '--who': authorColor.get(l.m.uid), '--heat': heat(l.m.ts) }" :title="handle(l.m) + ' · ' + new Date(l.m.ts).toLocaleString('vi-VN')">
                  <template v-if="hunkStart(n)"><i class="vs-av">{{ (mine(l.m) ? app.myName : l.m.name).trim().charAt(0).toUpperCase() }}</i><b>{{ handle(l.m) }}</b><small>{{ ago(l.m.ts) }}</small></template>
                </span>
                <span class="ln">{{ n + 1 }}</span>
                <code><span v-for="(t, k) in l.toks" :key="k" :class="tokClass(t, l.m)">{{ t[1] }}</span></code>
              </div>
              <div v-else class="vs-line vs-msg" :class="{ sel: selId === l.m.id, mine: mine(l.m), deleted: l.m.deleted }" :data-id="l.m.id" @click="pick(l.m)" @dblclick="mine(l.m) ? edit(l.m) : reply(l.m)">
                <span class="vs-gb" :class="{ first: hunkStart(n) && n > 0 }" :style="{ '--who': authorColor.get(l.m.uid), '--heat': heat(l.m.ts) }" :title="handle(l.m) + ' · ' + new Date(l.m.ts).toLocaleString('vi-VN')">
                  <template v-if="hunkStart(n)"><i class="vs-av">{{ (mine(l.m) ? app.myName : l.m.name).trim().charAt(0).toUpperCase() }}</i><b>{{ handle(l.m) }}</b><small>{{ ago(l.m.ts) }}</small></template>
                </span>
                <span class="ln">{{ n + 1 }}</span>
                <code>
                  <template v-if="l.inner"><span class="tk-p">{{ IN[1] }}</span></template>
                  <span v-if="l.m.re && !l.m.deleted" class="tk-c">/* ↪ {{ l.m.re.name }}: {{ l.m.re.text }} */ </span>
                  <span v-for="(t, k) in l.pre.slice(l.inner ? 1 : 0)" :key="'a' + k" :class="tokClass(t, l.m)">{{ t[1] }}</span>
                  <i v-if="l.m.deleted" class="tk-c">/* tin nhắn đã thu hồi */</i>
                  <img v-else-if="l.m.st" class="vs-sticker" :src="stickerUrl(l.m.st)" alt="sticker" />
                  <template v-else-if="l.m.img">
                    <img v-if="imgGet(l.m.img.i)" class="vs-photo" :src="imgGet(l.m.img.i)" alt="Ảnh" @click.stop="app.lightbox = imgGet(l.m.img.i)!" />
                    <span v-else class="tk-c">/* {{ chat.missingImages.has(l.m.img.i) ? 'ảnh không còn' : 'đang tải ảnh…' }} */</span>
                  </template>
                  <span v-else-if="l.m.file" class="vs-inline"><FileCard :file="l.m.file" /></span>
                  <span v-else-if="l.m.voice" class="vs-inline"><VoicePlayer :voice="l.m.voice" /></span>
                  <span v-else-if="l.m.song" class="vs-inline"><SongCard :m="l.m" /></span>
                  <span v-else class="tk-s">{{ quote(l.m.text) }}<RichText :text="escaped(l.m.text)" :query="chat.searchQ" />{{ quote(l.m.text) }}</span>
                  <span v-for="(t, k) in l.post" :key="'b' + k" :class="tokClass(t, l.m)">{{ t[1] }}</span>
                  <span v-if="l.m.edited && !l.m.deleted" class="vs-blame">edited</span>
                  <span v-if="reacts(l.m)" class="vs-reacts">{{ reacts(l.m) }}</span>
                </code>
                <span v-if="!l.m.deleted" class="vs-lens" @click.stop>
                  <button data-test="vs-reply" @click="reply(l.m)">Reply</button>
                  <template v-if="canModify(l.m, identity.uid)">
                    <button v-if="!l.m.st && !l.m.img && !l.m.file && !l.m.voice && !l.m.song" @click="edit(l.m)">Edit</button><button @click="recall(l.m)">Unsend</button>
                  </template>
                  <template v-if="l.m.song"><button v-for="i in l.m.uid === identity.uid ? 0 : 5" :key="i" class="em star" :class="{ on: i <= (l.m.rates?.[identity.uid]?.s || 0) }" :title="'Rate ' + i + ' star' + (i > 1 ? 's' : '')" @click="chat.rateSong(l.m, i === l.m.rates?.[identity.uid]?.s ? 0 : i)">★</button></template>
                  <template v-else><button v-for="e in REACTIONS" :key="e" class="em" :title="'React ' + e" @click="chat.toggleReact(l.m, e)">{{ e }}</button></template>
                </span>
              </div>
            </template>
            <div class="vs-line vs-cursor"><span class="vs-gb" /><span class="ln">{{ lines.length + 1 }}</span><code><i class="caret" /></code></div>
          </div>
          <div class="vs-minimap" aria-hidden="true"><i v-for="(l, k) in lines.slice(-120)" :key="k" :class="l.kind === 'day' ? 'c' : mine(l.m) ? 'mm-me' : ''" :style="{ width: Math.min(100, 12 + (l.kind === 'msg' ? msgPreview(l.m).length : l.text.length)) + '%' }" /></div>
        </div>

        <section v-if="panelOpen" class="vs-panel">
          <div class="vs-ptabs">
            <button :class="{ on: panelTab === 'problems' }" @click="panelTab = 'problems'">PROBLEMS<b v-if="waiting" class="vs-badge sm">{{ waiting }}</b></button>
            <button :class="{ on: panelTab === 'output' }" @click="panelTab = 'output'">OUTPUT</button>
            <button @click="decor">DEBUG CONSOLE</button>
            <button :class="{ on: panelTab === 'terminal' }" @click="panelTab = 'terminal'">TERMINAL</button>
            <span class="vs-grow" />
            <span class="vs-muted">⌄ chat</span>
            <span class="vs-ptools">
              <button title="Send File" aria-label="Send file" data-test="vs-attach" @click="composer?.pick()"><Icon name="attach" :size="16" /></button>
              <button title="Record Voice Message" aria-label="Record voice message" @click="composer?.startRec()"><Icon name="mic" :size="16" /></button>
              <button title="Emoji & Stickers" aria-label="Emoji and stickers" data-test="vs-emoji" @click="panelTab = 'terminal'; composer?.toggleEmoji()"><Icon name="emoji" :size="16" /></button>
              <button title="Send (Enter)" aria-label="Send" @click="composer?.send()"><Icon name="send" :size="16" /></button>
              <i class="vs-tsep" />
              <button title="Hide Panel" aria-label="Hide panel" @click="panelOpen = false"><Icon name="close" :size="16" /></button>
            </span>
          </div>
          <div v-show="panelTab === 'terminal'" class="vs-term">
            <div class="vs-term-log">
              <span class="tk-c">Connection: {{ chat.status === 'online' ? 'connected, end-to-end encrypted' : chat.status === 'connecting' ? 'connecting…' : 'disconnected' }} · {{ chat.onlineCount }} online</span>
              <span v-if="typingLine" class="vs-typing" data-test="typing-line">» {{ typingLine }}</span>
            </div>
            <div class="vs-term-input"><span class="vs-prompt">{{ prompt }}</span><ChatComposer ref="composer" /></div>
          </div>
          <div v-if="panelTab === 'output'" class="vs-out">
            <p v-for="p in chat.people" :key="p.uid"><span class="tk-t">[online]</span> {{ p.name }}</p>
            <p v-for="s in Object.values(chat.seen)" :key="s.uid"><span class="tk-c">[seen]</span> {{ s.name }} · {{ fmtTime(s.ts) }}</p>
            <p v-if="!chat.people.length && !Object.keys(chat.seen).length" class="vs-muted">No one else here yet.</p>
          </div>
          <div v-if="panelTab === 'problems'" class="vs-out">
            <p v-for="q in join.requests" :key="q.id">⚠ <b>{{ q.name }}</b> requests to join <button class="vs-link" @click="join.decide(q, true)">Approve</button> <button class="vs-link" @click="join.decide(q, false)">Reject</button></p>
            <p v-if="!join.requests.length" class="vs-muted">No problems have been detected in the workspace.</p>
          </div>
        </section>
      </main>

      <!-- secondary side bar: room info -->
      <aside v-if="secondary && chat.current" class="vs-side vs-second">
        <div class="vs-side-title">ROOM INFO<button @click="secondary = false">✕</button></div>
        <InfoPanel @rename="emit('rename')" @invite="emit('invite')" @remove="chat.current && emit('remove', chat.current)" @open="(r) => emit('open', r)" />
      </aside>
    </div>

    <!-- status bar -->
    <footer class="vs-status">
      <span class="vs-remote">⟩⟨ chat-nhanh</span>
      <span title="Room">⑂ {{ chat.current?.name }}</span>
      <span data-test="status">{{ chat.status === 'online' ? '⟳ Synced' : chat.status === 'connecting' ? '⟳ Connecting…' : '⊘ Offline' }}</span>
      <span>⊗ 0 ⚠ {{ waiting }}</span>
      <span v-if="typingLine" class="vs-typing-s">✎ {{ typingLine }}</span>
      <span class="vs-grow" />
      <MusicMini variant="code" @open="secondary = true" />
      <span>Ln {{ selLine || lines.length + 1 }}, Col 1</span>
      <span>Spaces: 2</span><span>UTF-8</span><span>{ } Chat</span>
      <span>👥 {{ chat.onlineCount }}</span>
      <button :title="app.pushOn ? 'Disable Notifications' : 'Enable Notifications'" @click="app.togglePush(chat.bus)">{{ app.pushOn ? '🔔' : '🔕' }}</button>
      <button :title="account.user ? 'Accounts' : 'Change Display Name'" @click="account.user ? (account.accountOpen = true) : emit('renameMe')"><Avatar :name="app.myName" :uid="account.myUid" :size="16" /></button>
    </footer>
  </div>
</template>
