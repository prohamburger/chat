<script setup lang="ts">
/**
 * Spreadsheet skin: the chat laid out as a workbook. Title bar, ribbon tabs
 * (File opens a backstage page), formula bar = message input, the grid holds
 * one message per row, each room is a sheet tab, status bar at the bottom.
 * Buttons without a chat meaning are there for the look.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { REACTIONS } from '@/config';
import { canModify } from '@/lib/message';
import { stickerUrl } from '@/lib/stickers';
import { dayKey, fmtTime } from '@/lib/text';
import type { Message, Room } from '@/types';
import { identity } from '@/services/identity';
import { imgGet } from '@/services/images';
import { setSoundOn, soundOn } from '@/services/sound';
import { useAccountStore } from '@/stores/account';
import { SKINS, useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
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
const emit = defineEmits<{ open: [room: Room]; create: []; remove: [room: Room]; rename: []; renameMe: []; invite: [] }>();

const TABS = ['Trang chủ', 'Chèn', 'Vẽ', 'Bố trí trang', 'Công thức', 'Dữ liệu', 'Xem lại', 'Xem', 'Trợ giúp'] as const;
const tab = ref<(typeof TABS)[number]>('Trang chủ');
const backstage = ref(false);
const pane = ref<'info' | 'friends' | null>(app.infoOpen ? 'info' : null);
watch(pane, (p) => app.toggleInfo(p === 'info'));
const composer = ref<InstanceType<typeof ChatComposer>>();
const grid = ref<HTMLElement>();
const zoom = ref(Number(localStorage.getItem('cn_zoom')) || 100);
watch(zoom, (z) => localStorage.setItem('cn_zoom', String(z)));
const sound = ref(soundOn());
function toggleSound() { sound.value = !sound.value; setSoundOn(sound.value); }

/* ---- grid ---- */
const COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];
const HEAD = ['Ngày', 'Giờ', 'Người gửi', 'Tin nhắn', 'Cảm xúc', 'Trạng thái'];
const EXTRA_ROWS = 40;
const msgs = computed(() => chat.messages);
const sel = ref<{ r: number; c: number }>({ r: 1, c: 0 });
const selMsg = computed<Message | null>(() => (sel.value.r >= 2 ? msgs.value[sel.value.r - 2] || null : null));
const cellName = computed(() => COLS[sel.value.c] + sel.value.r);
const cellText = computed(() => {
  const m = selMsg.value;
  if (sel.value.r === 1) return HEAD[sel.value.c] || '';
  if (!m) return '';
  return [new Date(m.ts).toLocaleDateString('vi-VN'), fmtTime(m.ts), m.uid === identity.uid ? 'Bạn' : m.name, m.text, reactText(m), statusOf(m)][sel.value.c] || '';
});
function select(r: number, c: number) { sel.value = { r, c }; }
const mine = (m: Message) => m.uid === identity.uid;
const reactText = (m: Message) => REACTIONS.filter((e) => m.reactions[e]?.length).map((e) => e + ' ' + m.reactions[e].length).join('  ');
function statusOf(m: Message) {
  if (!mine(m)) return '';
  const seen = Object.values(chat.seen).filter((s) => s.ts >= m.ts).length;
  return seen ? 'Đã xem (' + seen + ')' : m.seq ? 'Đã gửi' : 'Đang gửi…';
}
const newDay = (i: number) => i === 0 || dayKey(msgs.value[i - 1].ts) !== dayKey(msgs.value[i].ts);

watch(() => msgs.value.map((m) => m.img?.i).filter(Boolean).join(), () => { for (const m of msgs.value) if (m.img && !imgGet(m.img.i)) chat.ensureImage(m.img.i); }, { immediate: true });

// Keep the newest row in view when a message arrives (unless reading older ones).
// "Bottom" is the last message row, not the end of the table (empty rows follow it).
const SPARE = 3; // empty rows left visible under the newest message
function lastRow() { const rows = grid.value?.querySelectorAll<HTMLElement>('tr.xl-msg'); return rows?.length ? rows[rows.length - 1] : null; }
function nearBottom() {
  const g = grid.value, row = lastRow();
  return !g || !row || row.offsetTop + row.offsetHeight - (g.scrollTop + g.clientHeight) < 200;
}
async function toBottom() {
  await nextTick();
  const g = grid.value, row = lastRow();
  if (!g || !row) return;
  const rowH = row.offsetHeight || 22;
  g.scrollTop = Math.max(0, row.offsetTop + rowH + SPARE * 23 - g.clientHeight);
}
watch(() => msgs.value.length, (n, o) => { if (!o || nearBottom()) toBottom(); });
watch(() => chat.current?.r, () => { sel.value = { r: 1, c: 0 }; toBottom(); });
onMounted(toBottom);
async function onScroll() {
  const g = grid.value;
  if (!g || g.scrollTop > 40 || !chat.hasOlder || chat.loadingOlder) return;
  const h = g.scrollHeight;
  if (await chat.loadOlder()) { await nextTick(); g.scrollTop = g.scrollHeight - h; }
}

/* ---- actions on the selected message ---- */
const canEdit = computed(() => !!selMsg.value && canModify(selMsg.value, identity.uid) && !selMsg.value.st && !selMsg.value.img && !selMsg.value.file && !selMsg.value.voice);
const canRecall = computed(() => !!selMsg.value && canModify(selMsg.value, identity.uid));
function need(): Message | null {
  if (!selMsg.value || selMsg.value.deleted) { app.toast('Chọn một hàng tin nhắn trong bảng trước'); return null; }
  return selMsg.value;
}
function reply() { const m = need(); if (m) { chat.setReply(m); composer.value?.focus(); } }
function edit() { const m = need(); if (m && canEdit.value) { chat.startEdit(m); composer.value?.focus(); } }
async function recall() {
  const m = need();
  if (!m || !canRecall.value) return;
  if (await app.ask({ title: 'Thu hồi tin nhắn?', text: 'Tin nhắn sẽ bị xoá với mọi người trong phòng.', ok: 'Thu hồi', danger: true, input: false })) chat.recall(m);
}
function react(e: string) { const m = need(); if (m) chat.toggleReact(m, e); }
function copy() {
  const t = cellText.value;
  if (t) navigator.clipboard?.writeText(t).then(() => app.toast('Đã sao chép ' + cellName.value), () => app.toast('Không sao chép được'));
}
function onKey(e: KeyboardEvent) {
  const n = msgs.value.length + 1 + EXTRA_ROWS;
  const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const d = moves[e.key];
  if (d) { e.preventDefault(); select(Math.min(n, Math.max(1, sel.value.r + d[0])), Math.min(COLS.length - 1, Math.max(0, sel.value.c + d[1]))); return; }
  if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); if (e.key === 'F2' && canEdit.value) edit(); else composer.value?.focus(); }
  if (e.key === 'Delete' && canRecall.value) recall();
  if ((e.ctrlKey || e.metaKey) && e.key === 'c') copy();
}
function decor() { app.toast('Nút này chỉ để trang trí'); }
function search() { tab.value = 'Trang chủ'; nextTick(() => document.querySelector<HTMLInputElement>('.xl-search input')?.focus()); }
function toBasic() { backstage.value = false; app.setSkin('basic'); }
function account_() { backstage.value = false; if (account.user) account.accountOpen = true; else account.loginOpen = 'login'; }
const typingLine = computed(() => (chat.typingNames.length ? chat.typingNames.join(', ') + ' đang soạn tin…' : ''));
</script>

<template>
  <div class="xl" :style="{ '--z': zoom / 100 }">
    <!-- title bar -->
    <header class="xl-title">
      <div class="xl-qat">
        <span class="xl-appicon">▦</span>
        <label class="xl-autosave"><span>Tự động lưu</span><i class="xl-toggle on" /></label>
        <button title="Lưu (tin nhắn được lưu tự động)" @click="app.toast('Tin nhắn đã được lưu tự động')">💾</button>
        <button title="Hoàn tác" @click="decor">↶</button>
        <button title="Làm lại" @click="decor">↷</button>
        <button title="Tuỳ chỉnh" @click="decor">⌄</button>
      </div>
      <div class="xl-docname">{{ chat.current?.name || 'Sổ làm việc' }} · Đã lưu ⌄</div>
      <label class="xl-search"><span>🔍</span><input v-model="chat.searchQ" placeholder="Tìm kiếm (Alt + Q)" aria-label="Tìm trong tin nhắn" /></label>
      <button class="xl-user" :title="account.user ? 'Tài khoản' : 'Đổi tên hiển thị'" data-test="me" @click="account.user ? (account.accountOpen = true) : emit('renameMe')">
        <span>{{ app.myName }}</span><Avatar :name="app.myName" :uid="account.myUid" :size="26" />
      </button>
      <div class="xl-win"><span>—</span><span>☐</span><span>✕</span></div>
    </header>

    <!-- ribbon tabs -->
    <nav class="xl-tabs">
      <button class="xl-file" data-test="xl-file" @click="backstage = true">Tệp</button>
      <button v-for="t in TABS" :key="t" :class="{ on: tab === t }" @click="tab = t">{{ t }}</button>
      <span class="xl-grow" />
      <button class="xl-pill" title="Thông tin phòng, thành viên" @click="pane = pane === 'info' ? null : 'info'">💬 Bình luận</button>
      <button class="xl-share" title="Chép link mời" data-test="invite" @click="emit('invite')">⇪ Chia sẻ</button>
    </nav>

    <!-- ribbon -->
    <section class="xl-ribbon">
      <template v-if="tab === 'Trang chủ'">
        <div class="xl-grp"><div class="xl-row">
          <button class="xl-big" title="Dán ảnh/tệp: bấm vào thanh công thức rồi Ctrl+V" @click="composer?.focus()"><b>📋</b>Dán</button>
          <div class="xl-col"><button @click="decor">✂ Cắt</button><button @click="copy">⧉ Sao chép</button><button @click="decor">🖌 Định dạng</button></div>
        </div><small>Bảng tạm</small></div>
        <div class="xl-grp"><div class="xl-col">
          <div class="xl-row"><select class="xl-font" @change="decor"><option>Aptos Narrow</option><option>Calibri</option></select><select class="xl-size" @change="decor"><option>11</option><option>12</option></select><button @click="decor">A⁺</button><button @click="decor">A⁻</button></div>
          <div class="xl-row"><button @click="decor"><b>B</b></button><button @click="decor"><i>I</i></button><button @click="decor"><u>U</u></button><button @click="decor">▦</button><button @click="decor">🪣</button><button @click="decor"><span style="color:#c00">A</span></button></div>
        </div><small>Phông chữ</small></div>
        <div class="xl-grp"><div class="xl-col">
          <div class="xl-row"><button @click="decor">≡</button><button @click="decor">≣</button><button @click="decor">⇥</button><button @click="decor">↵ Ngắt dòng</button></div>
          <div class="xl-row"><button @click="decor">⫷</button><button @click="decor">☰</button><button @click="decor">⫸</button><button @click="decor">⊞ Gộp &amp; căn giữa</button></div>
        </div><small>Căn chỉnh</small></div>
        <div class="xl-grp"><div class="xl-row">
          <button class="xl-big" data-test="xl-reply" @click="reply"><b>↩</b>Trả lời</button>
          <button class="xl-big" :disabled="!canEdit" data-test="xl-edit" @click="edit"><b>✎</b>Sửa</button>
          <button class="xl-big" :disabled="!canRecall" data-test="xl-recall" @click="recall"><b>🗑</b>Thu hồi</button>
          <div class="xl-col xl-reacts"><div class="xl-row"><button v-for="e in REACTIONS.slice(0, 3)" :key="e" :title="'Thả ' + e" @click="react(e)">{{ e }}</button></div><div class="xl-row"><button v-for="e in REACTIONS.slice(3)" :key="e" :title="'Thả ' + e" @click="react(e)">{{ e }}</button></div></div>
        </div><small>Tin nhắn</small></div>
        <div class="xl-grp"><div class="xl-row">
          <button class="xl-big" @click="decor"><b>▤</b>Định dạng<br />có điều kiện</button>
          <button class="xl-big" @click="decor"><b>▦</b>Định dạng<br />bảng</button>
        </div><small>Kiểu</small></div>
        <div class="xl-grp"><div class="xl-row">
          <button class="xl-big" @click="composer?.pick()"><b>📎</b>Chèn</button>
          <button class="xl-big" @click="composer?.startRec()"><b>🎤</b>Ghi âm</button>
        </div><small>Ô</small></div>
        <div class="xl-grp"><div class="xl-col"><button @click="decor">Σ Tự động tính tổng</button><button @click="search">🔍 Tìm &amp; chọn</button><button @click="chat.searchQ = ''">⌫ Xoá tìm kiếm</button></div><small>Chỉnh sửa</small></div>
      </template>
      <template v-else-if="tab === 'Chèn'">
        <div class="xl-grp"><div class="xl-row"><button class="xl-big" @click="composer?.pick()"><b>🖼</b>Ảnh / Tệp</button><button class="xl-big" @click="composer?.toggleEmoji()"><b>😀</b>Biểu tượng<br />&amp; Sticker</button><button class="xl-big" @click="composer?.startRec()"><b>🎤</b>Tin nhắn<br />thoại</button></div><small>Minh hoạ</small></div>
        <div class="xl-grp"><div class="xl-row"><button class="xl-big" @click="decor"><b>📊</b>Biểu đồ<br />đề xuất</button><button class="xl-big" @click="decor"><b>📈</b>Đường</button><button class="xl-big" @click="decor"><b>🥧</b>Tròn</button></div><small>Biểu đồ</small></div>
        <div class="xl-grp"><div class="xl-row"><button class="xl-big" @click="emit('invite')"><b>🔗</b>Liên kết<br />mời</button><button class="xl-big" @click="pane = 'info'"><b>💬</b>Bình luận</button></div><small>Liên kết</small></div>
      </template>
      <template v-else-if="tab === 'Dữ liệu'">
        <div class="xl-grp"><div class="xl-row"><button class="xl-big" @click="account.tick()"><b>⟳</b>Làm mới<br />tất cả</button><button class="xl-big" @click="pane = 'friends'"><b>👥</b>Bạn bè</button><button class="xl-big" @click="pane = 'info'"><b>🧑‍🤝‍🧑</b>Thành viên</button></div><small>Truy vấn &amp; kết nối</small></div>
        <div class="xl-grp"><div class="xl-row"><button class="xl-big" @click="search"><b>⏷</b>Lọc</button><button class="xl-big" @click="decor"><b>⇅</b>Sắp xếp</button></div><small>Sắp xếp &amp; lọc</small></div>
      </template>
      <template v-else-if="tab === 'Xem lại'">
        <div class="xl-grp"><div class="xl-row"><button class="xl-big" @click="pane = 'info'"><b>👁</b>Ai đã xem</button><button class="xl-big" :class="{ on: app.pushOn }" @click="app.togglePush(chat.bus)"><b>🔔</b>Thông báo<br />{{ app.pushOn ? 'đang bật' : 'đang tắt' }}</button><button class="xl-big" :class="{ on: sound }" @click="toggleSound"><b>🔊</b>Âm thanh<br />{{ sound ? 'đang bật' : 'đang tắt' }}</button></div><small>Theo dõi</small></div>
        <div class="xl-grp"><div class="xl-row"><button class="xl-big" @click="decor"><b>ABC</b>Chính tả</button><button class="xl-big" @click="emit('rename')"><b>✎</b>Đổi tên<br />trang tính</button></div><small>Soát lỗi</small></div>
      </template>
      <template v-else-if="tab === 'Xem'">
        <div class="xl-grp"><div class="xl-row"><button v-for="s in SKINS" :key="s.id" class="xl-big" :class="{ on: app.skin === s.id }" :data-skin-id="s.id" @click="app.setSkin(s.id)"><b class="xl-sw" :style="{ background: `linear-gradient(135deg, ${s.colors[0]} 50%, ${s.colors[1]} 50%)` }" />{{ s.name }}</button></div><small>Giao diện</small></div>
        <div class="xl-grp"><div class="xl-row"><button class="xl-big" :class="{ on: pane === 'info' }" @click="pane = pane === 'info' ? null : 'info'"><b>ℹ</b>Thông tin<br />phòng</button><button class="xl-big" :class="{ on: pane === 'friends' }" @click="pane = pane === 'friends' ? null : 'friends'"><b>👥</b>Bạn bè</button></div><small>Ngăn</small></div>
        <div class="xl-grp"><div class="xl-row"><button class="xl-big" @click="zoom = 100"><b>🔍</b>100%</button><button class="xl-big" @click="zoom = Math.min(200, zoom + 10)"><b>＋</b>Phóng to</button><button class="xl-big" @click="zoom = Math.max(50, zoom - 10)"><b>－</b>Thu nhỏ</button></div><small>Thu phóng</small></div>
      </template>
      <template v-else>
        <div class="xl-grp"><div class="xl-row"><button v-for="b in ['Lề', 'Hướng', 'Khổ giấy', 'Vùng in', 'Ngắt trang', 'Nền']" :key="b" class="xl-big" @click="decor"><b>▭</b>{{ b }}</button></div><small>{{ tab }}</small></div>
        <div v-if="tab === 'Công thức'" class="xl-grp"><div class="xl-row"><button class="xl-big" @click="composer?.focus()"><b>fx</b>Chèn<br />hàm</button></div><small>Thư viện hàm</small></div>
      </template>
    </section>

    <!-- formula bar = message input -->
    <div class="xl-fbar">
      <div class="xl-namebox" data-test="namebox">{{ cellName }}</div>
      <div class="xl-fx"><span>✕</span><span>✓</span><i>fx</i></div>
      <div class="xl-input"><ChatComposer ref="composer" /></div>
      <MusicMini variant="sheet" @open="pane = 'info'" />
    </div>

    <!-- grid + task pane -->
    <div class="xl-main">
      <div ref="grid" class="xl-grid" tabindex="0" data-test="messages" @scroll.passive="onScroll" @keydown="onKey">
        <table :style="{ fontSize: 'calc(14.5px * var(--z))' }">
          <colgroup><col class="c-rn" /><col class="c-a" /><col class="c-b" /><col class="c-c" /><col class="c-d" /><col class="c-e" /><col class="c-f" /><col v-for="c in COLS.slice(6)" :key="c" class="c-x" /></colgroup>
          <thead><tr><th class="corner" />
            <th v-for="(c, i) in COLS" :key="c" :class="{ hi: sel.c === i }" @click="select(sel.r, i)">{{ c }}</th>
          </tr></thead>
          <tbody>
            <tr class="hdr">
              <th :class="{ hi: sel.r === 1 }">1</th>
              <td v-for="(h, i) in COLS" :key="h" :class="{ sel: sel.r === 1 && sel.c === i }" @click="select(1, i)">{{ HEAD[i] || '' }}<span v-if="HEAD[i]" class="xl-filter">⏷</span></td>
            </tr>
            <tr v-if="chat.hasOlder" class="xl-older"><th>…</th><td :colspan="COLS.length">{{ chat.loadingOlder ? 'Đang tải tin cũ…' : 'Cuộn lên để tải tin cũ hơn' }}</td></tr>
            <tr v-for="(m, i) in msgs" :key="m.id" class="xl-msg" :class="{ mine: mine(m), deleted: m.deleted, rowsel: sel.r === i + 2, newday: newDay(i) }" :data-id="m.id">
              <th :class="{ hi: sel.r === i + 2 }" @click="select(i + 2, 0)">{{ i + 2 }}</th>
              <td :class="{ sel: sel.r === i + 2 && sel.c === 0 }" @click="select(i + 2, 0)">{{ newDay(i) ? new Date(m.ts).toLocaleDateString('vi-VN') : '' }}</td>
              <td :class="{ sel: sel.r === i + 2 && sel.c === 1 }" @click="select(i + 2, 1)">{{ fmtTime(m.ts) }}</td>
              <td class="who" :class="{ sel: sel.r === i + 2 && sel.c === 2 }" @click="select(i + 2, 2)">{{ mine(m) ? 'Bạn' : m.name }}</td>
              <td class="content" :class="{ sel: sel.r === i + 2 && sel.c === 3 }" @click="select(i + 2, 3)" @dblclick="mine(m) ? edit() : reply()">
                <span v-if="m.re && !m.deleted" class="xl-quote">↪ {{ m.re.name }}: {{ m.re.text }}</span>
                <i v-if="m.deleted">Tin nhắn đã thu hồi</i>
                <img v-else-if="m.st" class="xl-sticker" :src="stickerUrl(m.st)" alt="sticker" />
                <template v-else-if="m.img">
                  <img v-if="imgGet(m.img.i)" class="xl-photo" :src="imgGet(m.img.i)" alt="Ảnh" @click.stop="app.lightbox = imgGet(m.img.i)!" />
                  <span v-else class="xl-muted">{{ chat.missingImages.has(m.img.i) ? '#REF! (ảnh không còn)' : 'Đang tải ảnh…' }}</span>
                </template>
                <FileCard v-else-if="m.file" :file="m.file" />
                <VoicePlayer v-else-if="m.voice" :voice="m.voice" />
                <SongCard v-else-if="m.song" :m="m" />
                <span v-else class="text"><RichText :text="m.text" :query="chat.searchQ" /></span>
                <span v-if="m.edited && !m.deleted" class="xl-muted"> (đã sửa)</span>
              </td>
              <td :class="{ sel: sel.r === i + 2 && sel.c === 4 }" @click="select(i + 2, 4)">{{ reactText(m) }}</td>
              <td class="xl-muted" :class="{ sel: sel.r === i + 2 && sel.c === 5 }" @click="select(i + 2, 5)">{{ statusOf(m) }}</td>
              <td v-for="(c, j) in COLS.slice(6)" :key="c" :class="{ sel: sel.r === i + 2 && sel.c === j + 6 }" @click="select(i + 2, j + 6)" />
            </tr>
            <tr v-for="k in EXTRA_ROWS" :key="'e' + k">
              <th :class="{ hi: sel.r === msgs.length + 1 + k }" @click="select(msgs.length + 1 + k, 0)">{{ msgs.length + 1 + k }}</th>
              <td v-for="(c, j) in COLS" :key="c" :class="{ sel: sel.r === msgs.length + 1 + k && sel.c === j }" @click="select(msgs.length + 1 + k, j)" />
            </tr>
          </tbody>
        </table>
      </div>
      <aside v-if="pane" class="xl-pane">
        <div class="xl-pane-head"><b>{{ pane === 'info' ? 'Thông tin phòng' : 'Bạn bè' }}</b><button title="Đóng" @click="pane = null">✕</button></div>
        <InfoPanel v-if="pane === 'info' && chat.current" @rename="emit('rename')" @invite="emit('invite')" @remove="chat.current && emit('remove', chat.current)" @open="(r) => emit('open', r)" />
        <FriendsPanel v-else-if="pane === 'friends'" @open="(r) => emit('open', r)" />
      </aside>
    </div>

    <!-- sheet tabs = rooms -->
    <footer class="xl-sheets">
      <button class="xl-nav" @click="decor">◀</button><button class="xl-nav" @click="decor">▶</button>
      <div class="xl-sheet-list">
        <button v-for="x in app.rooms" :key="x.r" class="xl-sheet" :class="{ on: chat.current?.r === x.r }" :data-room="x.r" :title="x.dm ? 'Chat riêng' : 'Phòng'" @click="emit('open', x)" @dblclick="chat.current?.r === x.r && emit('rename')">
          <MusicMark :r="x.r" /><span>{{ x.name }}</span><b v-if="app.unread[x.r]" class="xl-badge">{{ app.unread[x.r] }}</b>
        </button>
      </div>
      <button class="xl-add" title="Trang tính mới (phòng mới)" data-test="new-room" @click="emit('create')">⊕</button>
    </footer>

    <!-- status bar -->
    <footer class="xl-status">
      <span data-test="status">{{ chat.status === 'online' ? 'Sẵn sàng' : chat.status === 'connecting' ? 'Đang kết nối…' : 'Mất kết nối' }}</span>
      <span class="xl-acc">♿ Trợ năng: Sẵn sàng</span>
      <span v-if="typingLine" class="xl-typing" data-test="typing-line"><i class="dots"><b /><b /><b /></i>{{ typingLine }}</span>
      <span class="xl-grow" />
      <span>{{ chat.onlineCount }} người đang online</span>
      <span>Đếm: {{ msgs.length }}</span>
      <span class="xl-views"><b class="on">▦</b><b>▭</b><b>⊡</b></span>
      <button @click="zoom = Math.max(50, zoom - 10)">－</button>
      <input v-model.number="zoom" type="range" min="50" max="200" step="10" aria-label="Thu phóng" />
      <button @click="zoom = Math.min(200, zoom + 10)">＋</button>
      <span>{{ zoom }}%</span>
    </footer>

    <!-- File = backstage -->
    <div v-if="backstage" class="xl-back" data-test="backstage">
      <nav>
        <button class="xl-back-btn" @click="backstage = false">⟵</button>
        <button @click="backstage = false">⌂ Trang chủ</button>
        <button data-test="bs-new" @click="backstage = false; emit('create')">🗋 Mới</button>
        <button @click="backstage = false; pane = 'friends'">📂 Mở</button>
        <button @click="backstage = false; pane = 'info'">ℹ Thông tin</button>
        <button @click="backstage = false; emit('rename')">✎ Đổi tên</button>
        <button @click="backstage = false; emit('invite')">⇪ Chia sẻ</button>
        <button @click="backstage = false; chat.current && emit('remove', chat.current)">🗑 Đóng / Xoá</button>
        <span class="xl-grow" />
        <button data-test="bs-account" @click="account_">👤 {{ account.user ? 'Tài khoản' : 'Đăng nhập' }}</button>
        <button data-test="bs-basic" @click="toBasic">⚙ Tuỳ chọn: giao diện cơ bản</button>
      </nav>
      <div class="xl-back-body">
        <h1>Chào {{ app.myName }}</h1>
        <h3>Mới</h3>
        <div class="xl-tiles"><button class="xl-tile" @click="backstage = false; emit('create')"><span class="xl-blank" />Sổ làm việc trống<br /><small>Tạo phòng chat mới</small></button></div>
        <h3>Gần đây</h3>
        <ul class="xl-recent">
          <li v-for="x in [...app.rooms].sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, 12)" :key="x.r" @click="backstage = false; emit('open', x)">
            <span>▦</span><b>{{ x.name }}</b><small>{{ x.dm ? 'Chat riêng' : 'Phòng' }}{{ app.unread[x.r] ? ' · ' + app.unread[x.r] + ' tin mới' : '' }}</small>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>
