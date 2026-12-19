<script setup lang="ts">
/**
 * Project-tracker skin: top navigation with the chat's commands in its menus, a project
 * side bar, rooms listed as issues, the open room as an issue whose Activity comments are
 * the messages (the comment box is the input), and a Details column with the room's people,
 * join requests and settings. Items without a chat meaning are decoration.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { REACTIONS } from '@/config';
import { canModify } from '@/lib/message';
import { stickerUrl } from '@/lib/stickers';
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

const composer = ref<InstanceType<typeof ChatComposer>>();
const activity = ref<HTMLElement>();
const sound = ref(soundOn());
function toggleSound() { sound.value = !sound.value; setSoundOn(sound.value); }
function decor() { app.toast('Mục này chỉ để trang trí'); }

/* ---- naming: rooms are issues of one project ---- */
function hash(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
const issueKey = (x: Room) => 'CHAT-' + (100 + (hash(x.r) % 900));
const mine = (m: Message) => m.uid === identity.uid;
const who = (m: Message) => (mine(m) ? app.myName : m.name);
function ago(ts: number) {
  const s = (Date.now() - ts) / 1000;
  const n = (v: number, u: string) => { const k = Math.floor(v); return `${k} ${u}${k > 1 ? 's' : ''} ago`; };
  if (s < 60) return 'just now';
  if (s < 3600) return n(s / 60, 'minute');
  if (s < 86400) return n(s / 3600, 'hour');
  const d = new Date(ts);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
const full = (ts: number) => new Date(ts).toLocaleString('vi-VN');

/* ---- top navigation menus ---- */
type Item = { label: string; key?: string; run?: () => void; off?: boolean; skin?: string; on?: boolean } | '-';
const menuOpen = ref<string | null>(null);
const filter = ref<'all' | 'rooms' | 'direct' | 'unread'>('all');
const list = ref<'issues' | 'teams'>('issues');
const MENUS = computed<Record<string, Item[]>>(() => ({
  'Your work': [...app.rooms].filter((x) => x.t).sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, 6).map((x) => ({ label: `${issueKey(x)}  ${x.name}`, run: () => emit('open', x) })),
  Projects: [
    { label: 'Chat nhanh (CHAT)', run: () => { list.value = 'issues'; filter.value = 'all'; } },
    '-',
    { label: 'Create project…', run: () => emit('create') },
    { label: 'View all projects', run: decor },
  ],
  Filters: [
    { label: 'All issues', run: () => { list.value = 'issues'; filter.value = 'all'; }, on: filter.value === 'all' },
    { label: 'Rooms', run: () => { list.value = 'issues'; filter.value = 'rooms'; }, on: filter.value === 'rooms' },
    { label: 'Direct messages', run: () => { list.value = 'issues'; filter.value = 'direct'; }, on: filter.value === 'direct' },
    { label: 'Unread', run: () => { list.value = 'issues'; filter.value = 'unread'; }, on: filter.value === 'unread' },
  ],
  Dashboards: [{ label: 'Default dashboard', run: decor }, { label: 'Create dashboard', run: decor }],
  Teams: [{ label: 'Friends', run: () => { list.value = 'teams'; } }, { label: 'Add friend…', run: () => { list.value = 'teams'; } }],
  Apps: SKINS.map((s) => ({ label: s.name, skin: s.id, on: app.skin === s.id, run: () => app.setSkin(s.id) })),
  Help: [
    { label: (app.pushOn ? 'Disable' : 'Enable') + ' push notifications', run: () => app.togglePush(chat.bus) },
    { label: (sound.value ? 'Mute' : 'Unmute') + ' message sound', run: toggleSound },
    '-',
    { label: 'Keyboard shortcuts', key: '?', run: () => app.toast('M: viết bình luận · Esc: huỷ') },
    { label: 'About', run: () => app.toast('Chat nhanh · tin nhắn mã hoá đầu-cuối') },
  ],
  Settings: [
    { label: 'Project settings', run: () => { settingsOpen.value = true; } },
    { label: 'Rename issue', key: 'F2', run: () => emit('rename') },
    { label: 'Copy invite link', run: () => emit('invite') },
    { label: 'Delete issue', run: () => chat.current && emit('remove', chat.current) },
    '-',
    { label: 'Switch to Basic theme', run: () => app.setSkin('basic') },
  ],
  Profile: [
    { label: account.user ? 'Account settings' : 'Log in', run: () => { if (account.user) account.accountOpen = true; else account.loginOpen = 'login'; } },
    { label: 'Change display name', run: () => (account.user ? (account.accountOpen = true) : emit('renameMe')) },
  ],
}));
const NAV = ['Your work', 'Projects', 'Filters', 'Dashboards', 'Teams', 'Apps'];
function run(it: Item) { if (it === '-' || it.off) return; menuOpen.value = null; it.run?.(); }
function toggle(name: string) { menuOpen.value = menuOpen.value === name ? null : name; }
const closeMenu = () => { menuOpen.value = null; reactFor.value = null; };
function onKeyGlobal(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (e.key === 'm' && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA/.test(t.tagName) && !t.isContentEditable) { e.preventDefault(); composer.value?.focus(); }
}
onMounted(() => { addEventListener('click', closeMenu); addEventListener('keydown', onKeyGlobal); });
onUnmounted(() => { removeEventListener('click', closeMenu); removeEventListener('keydown', onKeyGlobal); });

/* ---- issue list (rooms) ---- */
const issues = computed(() => app.rooms.filter((x) =>
  filter.value === 'rooms' ? !x.dm : filter.value === 'direct' ? !!x.dm : filter.value === 'unread' ? !!app.unread[x.r] : true));
const status = (x: Room) => (app.unread[x.r] ? 'new' : chat.current?.r === x.r ? 'progress' : 'todo');
const STATUS_LABEL = { new: 'NEW', progress: 'IN PROGRESS', todo: 'TO DO' } as const;
const results = computed(() => {
  const q = chat.searchQ.trim().toLowerCase();
  return q ? chat.messages.filter((m) => !m.deleted && m.text.toLowerCase().includes(q)).slice(-50).reverse() : [];
});
function jump(m: Message) { nextTick(() => activity.value?.querySelector(`[data-id="${m.id}"]`)?.scrollIntoView({ block: 'center' })); hi.value = m.id; setTimeout(() => { if (hi.value === m.id) hi.value = null; }, 2000); }
const hi = ref<string | null>(null);

/* ---- activity: one comment per message ---- */
const tab = ref<'all' | 'comments' | 'history' | 'worklog'>('comments');
const msgs = computed(() => chat.messages);
watch(() => msgs.value.map((m) => m.img?.i).filter(Boolean).join(), () => { for (const m of msgs.value) if (m.img && !imgGet(m.img.i)) chat.ensureImage(m.img.i); }, { immediate: true });
function nearBottom() { const e = activity.value; return !e || e.scrollHeight - e.scrollTop - e.clientHeight < 200; }
async function toBottom() { await nextTick(); const e = activity.value; if (e) e.scrollTop = e.scrollHeight; }
watch(() => msgs.value.length, (n, o) => { if (!o || nearBottom()) toBottom(); });
watch(() => chat.current?.r, () => { settingsOpen.value = false; toBottom(); });
watch(tab, toBottom);
onMounted(toBottom);
async function onScroll() {
  const e = activity.value;
  if (!e || e.scrollTop > 40 || !chat.hasOlder || chat.loadingOlder || tab.value === 'worklog') return;
  const h = e.scrollHeight;
  if (await chat.loadOlder()) { await nextTick(); e.scrollTop = e.scrollHeight - h; }
}
const canEdit = (m: Message) => canModify(m, identity.uid) && !m.st && !m.img && !m.file && !m.voice && !m.song;
function reply(m: Message) { if (!m.deleted) { chat.setReply(m); composer.value?.focus(); } }
function edit(m: Message) { if (canEdit(m)) { chat.startEdit(m); composer.value?.focus(); } }
async function recall(m: Message) {
  if (await app.ask({ title: 'Thu hồi tin nhắn?', text: 'Tin nhắn sẽ bị xoá với mọi người trong phòng.', ok: 'Thu hồi', danger: true, input: false })) chat.recall(m);
}
const reactFor = ref<string | null>(null);
const reactsOf = (m: Message) => REACTIONS.filter((e) => m.reactions[e]?.length).map((e) => ({ e, n: m.reactions[e].length, me: m.reactions[e].some((r) => r.u === identity.uid), who: m.reactions[e].map((r) => r.n).join(', ') }));
const QUICK = ['Ok, mình nắm rồi 👍', 'Cần hỗ trợ không?', 'Đang làm, xong sẽ báo nhé', 'Bạn nói rõ hơn được không?', 'Cảm ơn nhé!'];
const typingLine = computed(() => (chat.typingNames.length ? chat.typingNames.join(', ') + (chat.typingNames.length > 1 ? ' are' : ' is') + ' typing a comment…' : ''));

/* ---- details column ---- */
const settingsOpen = ref(false);
const roomStatus = ref<Record<string, string>>({});
const curStatus = computed(() => (chat.current && roomStatus.value[chat.current.r]) || 'In Progress');
const people = computed(() => [{ uid: identity.uid, name: app.myName }, ...chat.people]);
const created = computed(() => msgs.value[0]?.ts);
const updated = computed(() => msgs.value[msgs.value.length - 1]?.ts);
</script>

<template>
  <div class="pj">
    <!-- top navigation -->
    <header class="pj-top" @click.stop>
      <button class="pj-ic" title="Switch apps" @click="toggle('Apps')">⋮⋮⋮</button>
      <span class="pj-logo"><i>◆</i>Chat nhanh</span>
      <nav class="pj-nav">
        <div v-for="name in NAV" :key="name" class="pj-menu">
          <button :class="{ on: menuOpen === name }" :data-menu="name" @click="toggle(name)">{{ name }} <small>▾</small></button>
          <div v-if="menuOpen === name" class="pj-drop">
            <p class="pj-drop-h">{{ name === 'Your work' ? 'RECENT' : name === 'Apps' ? 'THEMES' : name.toUpperCase() }}</p>
            <template v-for="(it, k) in MENUS[name]" :key="k">
              <hr v-if="it === '-'" />
              <button v-else :class="{ on: it.on }" :data-item="it.label" :data-skin-id="it.skin" @click="run(it)"><span>{{ it.label }}</span><kbd v-if="it.key">{{ it.key }}</kbd></button>
            </template>
            <p v-if="!MENUS[name].length" class="pj-muted">Nothing here yet</p>
          </div>
        </div>
        <button class="pj-create" data-test="new-room" @click="emit('create')">+ Create</button>
      </nav>
      <span class="pj-grow" />
      <label class="pj-search"><span>⌕</span><input v-model="chat.searchQ" placeholder="Search" aria-label="Search comments" @focus="list = 'issues'" /></label>
      <div class="pj-menu">
        <button class="pj-ic" title="Notifications" data-menu="Notifications" @click="toggle('Notifications')">🔔<b v-if="join.requests.length" class="pj-badge">{{ join.requests.length }}</b></button>
        <div v-if="menuOpen === 'Notifications'" class="pj-drop right wide">
          <p class="pj-drop-h">NOTIFICATIONS</p>
          <div v-for="q in join.requests" :key="q.id" class="pj-note"><b>{{ q.name }}</b> requested access <span class="pj-grow" /><button class="pj-btn primary sm" @click="join.decide(q, true)">Approve</button><button class="pj-btn sm" @click="join.decide(q, false)">Decline</button></div>
          <p v-if="!join.requests.length" class="pj-muted">You have no unread notifications</p>
        </div>
      </div>
      <div v-for="name in ['Help', 'Settings']" :key="name" class="pj-menu">
        <button class="pj-ic" :title="name" :data-menu="name" @click="toggle(name)">{{ name === 'Help' ? '?' : '⚙' }}</button>
        <div v-if="menuOpen === name" class="pj-drop right">
          <p class="pj-drop-h">{{ name.toUpperCase() }}</p>
          <template v-for="(it, k) in MENUS[name]" :key="k">
            <hr v-if="it === '-'" />
            <button v-else :data-item="it.label" @click="run(it)"><span>{{ it.label }}</span><kbd v-if="it.key">{{ it.key }}</kbd></button>
          </template>
        </div>
      </div>
      <div class="pj-menu">
        <button class="pj-ic av" title="Your profile" data-menu="Profile" @click="toggle('Profile')"><Avatar :name="app.myName" :uid="account.myUid" :size="24" /></button>
        <div v-if="menuOpen === 'Profile'" class="pj-drop right">
          <p class="pj-drop-h">{{ app.myName.toUpperCase() }}</p>
          <template v-for="(it, k) in MENUS.Profile" :key="k"><button v-if="it !== '-'" :data-item="it.label" @click="run(it)">{{ it.label }}</button></template>
        </div>
      </div>
    </header>

    <div class="pj-body">
      <!-- project side bar -->
      <aside class="pj-side">
        <div class="pj-proj"><i class="pj-proj-ic">C</i><div><b>Chat nhanh</b><small>Software project</small></div></div>
        <p class="pj-side-h">PLANNING</p>
        <button @click="decor"><i>▤</i>Summary</button>
        <button @click="decor"><i>☰</i>Timeline</button>
        <button @click="decor"><i>≡</i>Backlog</button>
        <button @click="decor"><i>▥</i>Board</button>
        <button :class="{ on: list === 'issues' }" data-test="pj-issues" @click="list = 'issues'"><i>☑</i>Issues<b v-if="Object.keys(app.unread).length" class="pj-count">{{ Object.keys(app.unread).length }}</b></button>
        <button :class="{ on: list === 'teams' }" data-test="pj-teams" @click="list = 'teams'"><i>👥</i>Teams<b v-if="account.incoming.length" class="pj-count">{{ account.incoming.length }}</b></button>
        <button @click="decor"><i>📈</i>Reports</button>
        <p class="pj-side-h">DEVELOPMENT</p>
        <button @click="decor"><i>⟨⟩</i>Code</button>
        <button @click="decor"><i>⛟</i>Releases</button>
        <span class="pj-grow" />
        <button @click="decor"><i>📄</i>Project pages</button>
        <button @click="decor"><i>＋</i>Add shortcut</button>
        <button :class="{ on: settingsOpen }" @click="settingsOpen = !settingsOpen"><i>⚙</i>Project settings<b v-if="join.requests.length" class="pj-count">{{ join.requests.length }}</b></button>
        <p class="pj-side-foot">You're in a team-managed project</p>
      </aside>

      <!-- issue list -->
      <section class="pj-list">
        <template v-if="list === 'teams'">
          <div class="pj-list-h"><h2>Teams</h2></div>
          <div class="pj-friends"><FriendsPanel @open="(r) => emit('open', r)" /></div>
        </template>
        <template v-else-if="chat.searchQ.trim()">
          <div class="pj-list-h"><h2>Search</h2><small>{{ results.length }} comment{{ results.length === 1 ? '' : 's' }}</small></div>
          <ul class="pj-issues">
            <li v-for="m in results" :key="m.id" class="pj-hit" @click="jump(m)"><b>{{ who(m) }}</b><RichText :text="m.text.slice(0, 140)" :query="chat.searchQ" /></li>
          </ul>
        </template>
        <template v-else>
          <div class="pj-list-h">
            <h2>Issues</h2>
            <div class="pj-seg">
              <button v-for="f in (['all', 'rooms', 'direct', 'unread'] as const)" :key="f" :class="{ on: filter === f }" @click="filter = f">{{ f === 'all' ? 'All' : f === 'rooms' ? 'Rooms' : f === 'direct' ? 'Direct' : 'Unread' }}</button>
            </div>
          </div>
          <ul class="pj-issues">
            <li v-for="x in issues" :key="x.r" class="pj-issue" :class="{ on: chat.current?.r === x.r, unread: app.unread[x.r] }" :data-room="x.r" @click="emit('open', x)">
              <i class="pj-type" :class="x.dm ? 'task' : 'story'" :title="x.dm ? 'Task' : 'Story'">{{ x.dm ? '✓' : '❖' }}</i>
              <div class="pj-issue-main">
                <span class="pj-sum">{{ x.name }}<MusicMark :r="x.r" /></span>
                <span class="pj-meta"><small>{{ issueKey(x) }}</small><em :class="'pj-loz ' + status(x)">{{ STATUS_LABEL[status(x)] }}{{ app.unread[x.r] ? ' · ' + app.unread[x.r] : '' }}</em></span>
              </div>
              <Avatar :name="x.name" :uid="x.dm || x.r" :size="24" />
            </li>
            <li v-if="!issues.length" class="pj-muted pad">No issues match this filter</li>
          </ul>
          <div class="pj-list-f">{{ issues.length ? `1–${issues.length} of ${issues.length}` : '0 issues' }}</div>
        </template>
      </section>

      <!-- issue view -->
      <main v-if="chat.current" class="pj-issue-view">
        <div class="pj-main">
          <div class="pj-crumbs">Projects / Chat nhanh / <span class="pj-type sm" :class="chat.current.dm ? 'task' : 'story'">{{ chat.current.dm ? '✓' : '❖' }}</span> {{ issueKey(chat.current) }}</div>
          <h1 class="pj-title" title="Rename (F2)" @click="emit('rename')">{{ chat.current.name }}</h1>
          <div class="pj-actions">
            <button class="pj-btn" @click="composer?.pick()">📎 Attach</button>
            <button class="pj-btn" @click="emit('invite')">🔗 Link issue</button>
            <button class="pj-btn" @click="composer?.toggleEmoji()">☺ Emoji</button>
            <button class="pj-btn" @click="composer?.startRec()">🎙 Record</button>
            <button class="pj-btn" @click="decor">•••</button>
          </div>
          <div ref="activity" class="pj-scroll" data-test="messages" @scroll.passive="onScroll">
            <h3 class="pj-h3">Description</h3>
            <p class="pj-desc">{{ chat.current.dm ? 'Trò chuyện riêng' : 'Phòng chat nhóm' }} · mã hoá đầu-cuối · {{ chat.onlineCount }} online.</p>
            <h3 class="pj-h3">Activity</h3>
            <div class="pj-tabs">
              <span>Show:</span>
              <button v-for="t in (['all', 'comments', 'history', 'worklog'] as const)" :key="t" :class="{ on: tab === t }" @click="tab = t">{{ t === 'all' ? 'All' : t === 'comments' ? 'Comments' : t === 'history' ? 'History' : 'Work log' }}</button>
              <span class="pj-grow" /><span class="pj-muted">Oldest first ⇅</span>
            </div>
            <p v-if="chat.hasOlder && tab !== 'worklog'" class="pj-muted center">{{ chat.loadingOlder ? 'Loading older comments…' : 'Scroll up to load older comments' }}</p>

            <template v-if="tab === 'comments' || tab === 'all'">
              <div v-for="m in msgs" :key="m.id" class="pj-comment" :class="{ mine: mine(m), deleted: m.deleted, hi: hi === m.id }" :data-id="m.id">
                <Avatar :name="who(m)" :uid="m.uid" :size="32" />
                <div class="pj-c-body">
                  <div class="pj-c-head"><b>{{ who(m) }}</b><span :title="full(m.ts)">{{ ago(m.ts) }}</span><span v-if="m.edited && !m.deleted" class="pj-muted">· Edited</span></div>
                  <blockquote v-if="m.re && !m.deleted" class="pj-quote"><b>{{ m.re.name }}</b> {{ m.re.text }}</blockquote>
                  <div class="pj-c-text">
                    <i v-if="m.deleted" class="pj-muted">This comment was deleted.</i>
                    <img v-else-if="m.st" class="pj-sticker" :src="stickerUrl(m.st)" alt="sticker" />
                    <template v-else-if="m.img">
                      <img v-if="imgGet(m.img.i)" class="pj-photo" :src="imgGet(m.img.i)" alt="Ảnh" @click="app.lightbox = imgGet(m.img.i)!" />
                      <span v-else class="pj-muted">{{ chat.missingImages.has(m.img.i) ? 'Ảnh không còn' : 'Đang tải ảnh…' }}</span>
                    </template>
                    <FileCard v-else-if="m.file" :file="m.file" />
                    <VoicePlayer v-else-if="m.voice" :voice="m.voice" />
                    <SongCard v-else-if="m.song" :m="m" />
                    <RichText v-else :text="m.text" :query="chat.searchQ" />
                  </div>
                  <div v-if="!m.deleted" class="pj-c-foot" @click.stop>
                    <template v-if="!m.song"><button v-for="r in reactsOf(m)" :key="r.e" class="pj-react" :class="{ on: r.me }" :title="r.who" @click="chat.toggleReact(m, r.e)">{{ r.e }} {{ r.n }}</button></template>
                    <span v-if="!m.song" class="pj-react-add">
                      <button class="pj-react" title="Add reaction" @click="reactFor = reactFor === m.id ? null : m.id">☺⁺</button>
                      <span v-if="reactFor === m.id" class="pj-react-pop"><button v-for="e in REACTIONS" :key="e" @click="chat.toggleReact(m, e); reactFor = null">{{ e }}</button></span>
                    </span>
                    <button class="pj-link" data-test="pj-reply" @click="reply(m)">Reply</button>
                    <template v-if="canModify(m, identity.uid)">
                      <span>·</span><button v-if="canEdit(m)" class="pj-link" @click="edit(m)">Edit</button><span v-if="canEdit(m)">·</span><button class="pj-link" @click="recall(m)">Delete</button>
                    </template>
                  </div>
                </div>
              </div>
              <p v-if="!msgs.length" class="pj-muted center">No comments yet. Be the first to comment.</p>
            </template>
            <template v-if="tab === 'history' || tab === 'all'">
              <div v-for="s in Object.values(chat.seen)" :key="s.uid" class="pj-history"><Avatar :name="s.name" :uid="s.uid" :size="24" /><span><b>{{ s.name }}</b> viewed this issue</span><span class="pj-muted" :title="full(s.ts)">{{ ago(s.ts) }}</span></div>
              <div v-for="p in chat.people" :key="p.uid" class="pj-history"><Avatar :name="p.name" :uid="p.uid" :size="24" /><span><b>{{ p.name }}</b> is watching this issue</span><em class="pj-loz progress">ONLINE</em></div>
              <p v-if="tab === 'history' && !Object.keys(chat.seen).length && !chat.people.length" class="pj-muted center">No history yet.</p>
            </template>
            <p v-if="tab === 'worklog'" class="pj-muted center">No work has yet been logged on this issue.</p>
          </div>

          <!-- comment box = message input -->
          <div class="pj-compose">
            <div v-if="typingLine" class="pj-typing" data-test="typing-line">{{ typingLine }}</div>
            <div class="pj-compose-row">
              <Avatar :name="app.myName" :uid="account.myUid" :size="32" />
              <div class="pj-editor"><ChatComposer ref="composer" /></div>
            </div>
            <div class="pj-quick">
              <button v-for="q in QUICK" :key="q" @click="composer?.insert(q)">{{ q }}</button>
            </div>
            <p class="pj-tip"><b>Pro tip:</b> press <kbd>M</kbd> to comment</p>
          </div>
        </div>

        <!-- details -->
        <aside class="pj-details">
          <div class="pj-menu">
            <button class="pj-status" data-menu="Status" @click.stop="toggle('Status')">{{ curStatus }} ▾</button>
            <div v-if="menuOpen === 'Status'" class="pj-drop" @click.stop>
              <button v-for="s in ['To Do', 'In Progress', 'Done']" :key="s" :class="{ on: curStatus === s }" @click="chat.current && (roomStatus[chat.current.r] = s); menuOpen = null">{{ s }}</button>
            </div>
          </div>
          <div class="pj-box pj-music">
            <div class="pj-box-h">Now playing</div>
            <MusicMini variant="jira" @open="settingsOpen = true" />
          </div>
          <div class="pj-box">
            <div class="pj-box-h">Details</div>
            <dl class="pj-fields">
              <dt>Assignee</dt><dd><Avatar :name="app.myName" :uid="account.myUid" :size="24" />{{ app.myName }}</dd>
              <dt>Reporter</dt><dd><template v-if="msgs[0]"><Avatar :name="who(msgs[0])" :uid="msgs[0].uid" :size="24" />{{ who(msgs[0]) }}</template><span v-else class="pj-muted">None</span></dd>
              <dt>Labels</dt><dd><em class="pj-label">{{ chat.current.dm ? 'direct' : 'room' }}</em><em class="pj-label">e2e</em></dd>
              <dt>Watchers</dt><dd class="pj-people"><Avatar v-for="p in people" :key="p.uid" :name="p.name" :uid="p.uid" :size="24" :title="p.name" /><span>{{ people.length }}</span></dd>
              <dt>Priority</dt><dd><span class="pj-prio">═</span> Medium</dd>
              <dt>Sprint</dt><dd class="pj-blue">CHAT Sprint 1</dd>
            </dl>
          </div>
          <div v-if="join.requests.length" class="pj-box">
            <div class="pj-box-h">Access requests <em class="pj-count">{{ join.requests.length }}</em></div>
            <div v-for="q in join.requests" :key="q.id" class="pj-note"><b>{{ q.name }}</b><span class="pj-grow" /><button class="pj-btn primary sm" @click="join.decide(q, true)">Approve</button><button class="pj-btn sm" @click="join.decide(q, false)">Decline</button></div>
          </div>
          <div class="pj-box">
            <button class="pj-box-h btn" data-test="pj-settings" @click="settingsOpen = !settingsOpen">{{ settingsOpen ? '▾' : '▸' }} More fields <span class="pj-muted">· Room settings</span></button>
            <div v-if="settingsOpen" class="pj-info"><InfoPanel @rename="emit('rename')" @invite="emit('invite')" @remove="chat.current && emit('remove', chat.current)" @open="(r) => emit('open', r)" /></div>
          </div>
          <p class="pj-dates"><span v-if="created" :title="full(created)">Created {{ ago(created) }}</span><span v-if="updated" :title="full(updated)">Updated {{ ago(updated) }}</span></p>
        </aside>
      </main>
      <main v-else class="pj-issue-view empty">
        <div class="pj-empty"><b>No issue selected</b><p>Chọn một phòng trong danh sách hoặc tạo mới.</p><button class="pj-btn primary" @click="emit('create')">+ Create</button></div>
      </main>
    </div>
  </div>
</template>
