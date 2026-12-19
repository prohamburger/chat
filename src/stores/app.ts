/**
 * App-wide state: who I am, saved rooms, unread counts, dialogs/toasts, layout,
 * theme, install prompt and push notifications, plus listen-only sockets that
 * keep unread badges and previews of the rooms that are not open up to date.
 */
import { defineStore } from 'pinia';
import { computed, reactive, ref, shallowReactive, shallowRef } from 'vue';
import { BG_ROOMS_MAX } from '@/config';
import { sanitizeMsg } from '@/lib/message';
import type { Message, Room } from '@/types';
import { identity } from '@/services/identity';
import * as store from '@/services/storage';
import { ding } from '@/services/sound';
import { sanitizeMusic } from '@/stores/music';
import { createServerBus, type ServerBus } from '@/services/server-bus';
import { currentSubscription, pushSupported, shareRoomsWithWorker, subscribePush, unsubscribePush, isIos, isStandalone } from '@/services/push';

export interface AskOptions {
  title: string;
  text?: string;
  value?: string;
  placeholder?: string;
  ok?: string;
  danger?: boolean;
  cancellable?: boolean;
  input?: boolean;
}

type Theme = 'light' | 'dark' | 'auto';
export type Skin = 'basic' | 'code' | 'sheet' | 'jira';
export const SKINS: { id: Skin; name: string; colors: [string, string] }[] = [
  { id: 'basic', name: 'Cơ bản', colors: ['#f8fafd', '#0b57d0'] },
  { id: 'code', name: 'Visual Studio Code', colors: ['#1e1e1e', '#0078d4'] },
  { id: 'sheet', name: 'Excel', colors: ['#ffffff', '#107c41'] },
  { id: 'jira', name: 'Jira', colors: ['#f7f8f9', '#0c66e4'] },
];

interface BeforeInstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

export const useAppStore = defineStore('app', () => {
  /* ---- me ---- */
  const myName = ref(localStorage.getItem(store.KEYS.name) || '');
  function setMyName(n: string) { myName.value = n; localStorage.setItem(store.KEYS.name, n); }

  /* ---- rooms, previews and unread ---- */
  const rooms = ref<Room[]>(store.loadRooms());
  const unread = ref<Record<string, number>>(store.loadUnread());
  const lastMsg = reactive<Record<string, Message | undefined>>({}); // newest message per room (previews)

  function reloadFromStorage() {
    rooms.value = store.loadRooms();
    unread.value = store.loadUnread();
  }
  function persistRooms() {
    store.saveRooms(rooms.value);
    shareRoomsWithWorker(rooms.value);
  }
  function upsertRoom(r: Partial<Room> & { r: string }): Room {
    const list = store.loadRooms(); // other tabs may have changed it
    const i = list.findIndex((x) => x.r === r.r);
    if (i >= 0) list[i] = { ...list[i], ...r }; else list.unshift({ c: Date.now(), ...r } as Room);
    rooms.value = list;
    persistRooms();
    return list.find((x) => x.r === r.r)!;
  }
  function removeRoom(r: string) {
    rooms.value = store.loadRooms().filter((x) => x.r !== r);
    persistRooms();
    store.dropRoomCache(r);
    setUnread(r, 0);
    delete lastMsg[r];
  }
  function setUnread(r: string, n: number) {
    const u = store.loadUnread();
    if (n > 0) u[r] = n; else delete u[r];
    store.saveUnread(u);
    unread.value = u;
  }
  function notePreview(r: string, m: Message) {
    const cur = lastMsg[r];
    if (!cur || cur.ts <= m.ts || cur.id === m.id) lastMsg[r] = m;
  }
  function previewOf(r: string): Message | undefined {
    if (!(r in lastMsg)) {
      const list = store.loadMsgs(r);
      lastMsg[r] = list[list.length - 1];
    }
    return lastMsg[r];
  }

  /* ---- background rooms (unread badges) ---- */
  const bgBuses = new Map<string, ServerBus>();
  /** Rooms (listened to in the background) whose shared music is playing now. */
  const musicOn = reactive<Record<string, boolean>>({});
  /** Their music state as last received, for the room whose music I keep playing elsewhere. */
  const musicBg = shallowReactive<Record<string, { ver: number; value: unknown }>>({});
  /** The room whose music I listen to: always followed in the background, whatever its rank. */
  const musicRoom = ref('');
  const bgBus = (r: string) => bgBuses.get(r) || null;
  let currentRoom = '';
  let pushSub: PushSubscriptionJSON | null = null;

  function syncBackground(current = currentRoom) {
    currentRoom = current;
    // Listen to the most recently active rooms (by last message or opening), not just the first ones stored.
    const active = (x: Room) => Math.max(previewOf(x.r)?.ts || 0, x.t || 0, x.c || 0);
    const others = rooms.value.filter((x) => x.k && x.r !== current);
    const want = new Map(others.sort((a, b) => active(b) - active(a)).slice(0, BG_ROOMS_MAX).map((x) => [x.r, x]));
    const kept = others.find((x) => x.r === musicRoom.value);
    if (kept) want.set(kept.r, kept);
    for (const [r, b] of bgBuses) if (!want.has(r)) { b.close(); bgBuses.delete(r); if (r !== current) delete musicOn[r]; }
    for (const [r, x] of want) {
      if (bgBuses.has(r)) continue;
      const bus = createServerBus(r, x.k, {
        onEvent: (t, d) => onBackground(r, t, d),
        onMusic: (v, ver) => {
          const s = sanitizeMusic(v);
          musicOn[r] = !!s.now && s.play;
          if (ver >= (musicBg[r]?.ver || 0)) musicBg[r] = { ver, value: v };
        },
      }, { listen: true, after: null });
      if (pushSub) bus.setPush(pushSub);
      bgBuses.set(r, bus);
    }
  }
  function onBackground(r: string, t: string, d: unknown) {
    if (t !== 'msg' || currentRoom === r) return;
    const m = sanitizeMsg(d);
    if (!m) return;
    // Cache it so the room opens instantly; the full history is synced on entering.
    const list = store.loadMsgs(r);
    if (list.some((x) => x.id === m.id)) return;
    list.push(m);
    list.sort((a, b) => a.ts - b.ts);
    store.storeMsgs(r, list);
    notePreview(r, m);
    if (m.uid !== identity.uid) { setUnread(r, (store.loadUnread()[r] || 0) + 1); ding(); }
  }
  /** Stop push for one room (before it is deleted). */
  function unsubscribeRoom(r: string) { bgBuses.get(r)?.setPush(null); }

  /* ---- toast, dialog, lightbox ---- */
  const toastText = ref('');
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function toast(s: string) {
    toastText.value = s;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastText.value = ''; }, 2600);
  }

  const dialog = shallowRef<(AskOptions & { resolve: (v: string | boolean | null) => void }) | null>(null);
  function ask(o: AskOptions & { input: false }): Promise<boolean>;
  function ask(o: AskOptions): Promise<string | null>;
  function ask(o: AskOptions): Promise<string | boolean | null> {
    dialog.value?.resolve(null);
    return new Promise((resolve) => { dialog.value = { input: true, cancellable: true, ...o, resolve }; });
  }
  function closeDialog(v: string | boolean | null) {
    const d = dialog.value;
    dialog.value = null;
    d?.resolve(v);
  }

  const lightbox = ref<string | null>(null);

  /* ---- layout and theme ---- */
  const listOpen = ref(true); // mobile: show the room list instead of the chat
  const view = ref<'chats' | 'friends'>('chats'); // what the left column shows
  const infoOpen = ref(localStorage.getItem('cn_info') !== '0' && matchMedia('(min-width: 1200px)').matches);
  function toggleInfo(v = !infoOpen.value) { infoOpen.value = v; localStorage.setItem('cn_info', v ? '1' : '0'); }
  const theme = ref<Theme>((localStorage.getItem('cn_theme') as Theme) || 'auto');
  function setTheme(t: Theme) {
    theme.value = t;
    localStorage.setItem('cn_theme', t);
    document.documentElement.dataset.theme = t;
  }
  document.documentElement.dataset.theme = theme.value;
  /** Whole look on top of light/dark: basic (default), code editor, spreadsheet, project tracker. */
  const skin = ref<Skin>(SKINS.some((s) => s.id === localStorage.getItem('cn_skin')) ? (localStorage.getItem('cn_skin') as Skin) : 'basic');
  function setSkin(s: Skin) {
    skin.value = s;
    localStorage.setItem('cn_skin', s);
    document.documentElement.dataset.skin = s;
  }
  document.documentElement.dataset.skin = skin.value;

  /* ---- install (PWA) ---- */
  const installEvent = shallowRef<BeforeInstallPromptEvent | null>(null);
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent.value = e as BeforeInstallPromptEvent; });
  addEventListener('appinstalled', () => { installEvent.value = null; toast('Đã cài Chat nhanh'); });
  const canInstall = computed(() => !!installEvent.value || (isIos() && !isStandalone()));
  async function install() {
    if (installEvent.value) {
      await installEvent.value.prompt();
      installEvent.value = null;
    } else if (isIos()) {
      ask({ title: 'Cài lên iPhone/iPad', text: 'Trong Safari, bấm nút Chia sẻ rồi chọn "Thêm vào MH chính". Sau đó mở Chat nhanh từ màn hình chính để nhận thông báo.', ok: 'Đã hiểu', input: false, cancellable: false });
    }
  }

  /* ---- push notifications ---- */
  const pushOn = ref(false);
  async function initPush(currentBus: () => ServerBus | null) {
    if (!pushSupported() || localStorage.getItem(store.KEYS.push) !== '1') return;
    pushSub = await currentSubscription();
    pushOn.value = !!pushSub;
    if (pushSub) { for (const b of bgBuses.values()) b.setPush(pushSub); currentBus()?.setPush(pushSub); }
  }
  async function togglePush(currentBus: ServerBus | null) {
    if (pushOn.value) {
      for (const b of bgBuses.values()) b.setPush(null);
      currentBus?.setPush(null);
      await unsubscribePush();
      pushSub = null;
      pushOn.value = false;
      localStorage.removeItem(store.KEYS.push);
      return toast('Đã tắt thông báo');
    }
    if (isIos() && !isStandalone()) return install(); // iOS: push only works in the installed app
    const r = await subscribePush();
    if (r === 'unsupported') return toast('Trình duyệt này chưa hỗ trợ thông báo đẩy');
    if (r === 'denied') return toast('Bạn đã chặn thông báo – bật lại trong cài đặt trang web');
    if (r === 'error') return toast('Không bật được thông báo, thử lại sau');
    pushSub = r;
    pushOn.value = true;
    localStorage.setItem(store.KEYS.push, '1');
    await shareRoomsWithWorker(rooms.value);
    for (const b of bgBuses.values()) b.setPush(r);
    currentBus?.setPush(r);
    toast('Đã bật thông báo tin nhắn mới');
  }
  const pushSubscription = () => pushSub;

  return {
    myName, setMyName,
    rooms, unread, lastMsg, reloadFromStorage, upsertRoom, removeRoom, setUnread, notePreview, previewOf, persistRooms,
    syncBackground, unsubscribeRoom, musicOn, musicBg, musicRoom, bgBus,
    toastText, toast, dialog, ask, closeDialog, lightbox,
    listOpen, view, infoOpen, toggleInfo, theme, setTheme, skin, setSkin,
    canInstall, install,
    pushOn, initPush, togglePush, pushSubscription,
  };
});
