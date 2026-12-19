/**
 * Listening together: a shared YouTube queue per room.
 *
 * The whole state (queue + what plays + where) is one encrypted value kept by the room
 * server (worker/room.ts, op 'mset'). Every change is "read the latest version, change it,
 * write it back if nobody wrote in between", so two people adding at once both land, in
 * the order the server saw them: first come, first played.
 *
 * Each browser plays the video itself in the official YouTube player (MusicPlayer.vue),
 * at the position computed from the state and the server clock; no audio passes through us.
 *
 * Rights (checked by every client): anyone adds; the room owner removes any song and moves a
 * song to play next; whoever added a song may remove it; the owner or whoever chose the song
 * playing may pause, seek or skip it. Rooms without an owner: everyone may do everything.
 */
import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import { clean, randId } from '@/lib/text';
import { identity } from '@/services/identity';
import type { Message } from '@/types';
import { useAccountStore } from './account';
import { useAppStore } from './app';
import { useChatStore } from './chat';

/** `src`: the song card (message id) it came from, so a "listen again" vote queues it once. */
export interface Track { id: string; v: string; t: string; c: string; by: string; n: string; src?: string; /** length in seconds, once a player learned it */ d?: number }
export interface MusicState {
  q: Track[];
  now: Track | null;
  /** Seconds into `now` at server time `at`; it keeps running while `play`. */
  pos: number;
  at: number;
  play: boolean;
}
export interface VideoInfo { v: string; t: string; c: string; th?: string }

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const MAX_QUEUE = 50;
const EMPTY: MusicState = { q: [], now: null, pos: 0, at: 0, play: false };

function track(x: unknown): Track | null {
  const o = x as Partial<Track> | null;
  if (!o || typeof o.v !== 'string' || !VIDEO_ID.test(o.v)) return null;
  const src = clean(o.src, 40);
  const d = Math.round(Number(o.d) || 0);
  return { id: clean(o.id, 16) || randId(8), v: o.v, t: clean(o.t, 200) || 'YouTube', c: clean(o.c, 100), by: clean(o.by, 40), n: clean(o.n, 40) || 'Ẩn danh', ...(src ? { src } : {}), ...(d > 0 && d < 86400 ? { d } : {}) };
}
export function sanitizeMusic(x: unknown): MusicState {
  const o = x as Partial<MusicState> | null;
  if (!o || typeof o !== 'object') return { ...EMPTY };
  return {
    q: (Array.isArray(o.q) ? o.q : []).map(track).filter((t): t is Track => !!t).slice(0, MAX_QUEUE),
    now: track(o.now),
    pos: Math.max(0, Number(o.pos) || 0),
    at: Number(o.at) || 0,
    play: !!o.play,
  };
}

/** The video id in a YouTube link (watch, youtu.be, shorts, embed, music) or a bare id. */
export function videoIdOf(s: string): string | null {
  const t = s.trim();
  if (VIDEO_ID.test(t)) return t;
  let u: URL;
  try { u = new URL(t.includes('://') ? t : 'https://' + t); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1] || null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1] || null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

export const useMusicStore = defineStore('music', () => {
  const chat = useChatStore();
  const app = useAppStore();
  const account = useAccountStore();

  /** The open room's music. */
  const state = computed(() => sanitizeMusic(chat.music?.value));
  const ver = computed(() => chat.music?.ver || 0);

  /*
   * What this device plays: one room's music at a time (app.musicRoom), the room where I last
   * chose "Nghe cùng". It keeps playing while I chat elsewhere: that room is then followed in
   * the background (app.musicBg) and its queue still moves on when a song ends.
   */
  const playIsHere = computed(() => !!app.musicRoom && chat.current?.r === app.musicRoom);
  const playRaw = computed(() => (playIsHere.value && chat.music ? chat.music : app.musicBg[app.musicRoom] || null));
  const playing = computed(() => (app.musicRoom ? sanitizeMusic(playRaw.value?.value) : { ...EMPTY }));
  const playRoomName = computed(() => app.rooms.find((x) => x.r === app.musicRoom)?.name || '');
  // Remember the open room's latest music, to keep playing it without a gap after leaving.
  watch(() => chat.music, (m) => {
    const r = app.musicRoom;
    if (m && playIsHere.value && m.ver >= (app.musicBg[r]?.ver || 0)) app.musicBg[r] = m;
  });
  watch(() => app.musicRoom, () => app.syncBackground());
  watch(() => app.rooms.map((x) => x.r).join(), () => { if (app.musicRoom && !app.rooms.some((x) => x.r === app.musicRoom)) app.musicRoom = ''; });

  /** I listen to the open room's music (browsers only start sound after a click). */
  const listening = computed({
    get: () => playIsHere.value,
    set: (v: boolean) => {
      const r = chat.current?.r;
      if (!r) return;
      if (v) {
        if (app.musicRoom && app.musicRoom !== r && playing.value.now) app.toast('Đã chuyển sang nghe nhạc của phòng này');
        if (chat.music) app.musicBg[r] = chat.music;
        app.musicRoom = r;
      } else if (app.musicRoom === r) app.musicRoom = '';
    },
  });
  /** Stop playing music on this device, whichever room it came from. */
  function stop() { app.musicRoom = ''; }
  /** The song (track id) the player here could not play, and YouTube's error code. */
  const playError = ref<{ id: string; code: number } | null>(null);
  /** The browser would not start the song without a click here (autoplay policy). */
  const blocked = ref(false);
  /** Bumped by a click that should start the player (a user gesture). */
  const kick = ref(0);
  /** The error, if it concerns the open room's song. */
  const errorHere = computed(() => (playError.value && playError.value.id === state.value.now?.id ? playError.value : null));
  /** Length of the song playing, once the player here knows it (0: unknown). */
  const duration = ref(0);
  /** The place in the room info ("Nghe nhạc chung") where the video shows; none: it plays hidden. */
  const slot = shallowRef<HTMLElement | null>(null);
  const volume = ref(Number(localStorage.getItem('cn_vol') ?? 70));
  function setVolume(v: number) { volume.value = Math.min(100, Math.max(0, v)); localStorage.setItem('cn_vol', String(volume.value)); }

  const ownerUid = computed(() => {
    const o = chat.current ? account.meta[chat.current.r]?.owner : null;
    return o ? 'u_' + o : null;
  });
  const isOwner = computed(() => !ownerUid.value || ownerUid.value === identity.uid);
  const canRemove = (t: Track) => isOwner.value || t.by === identity.uid;
  const canControl = computed(() => isOwner.value || state.value.now?.by === identity.uid);
  const canBump = computed(() => isOwner.value);

  const serverNow = () => chat.bus?.serverNow() ?? Date.now();
  /** Where the song should be now, in seconds. */
  function position(s = state.value) {
    if (!s.now) return 0;
    return s.play ? s.pos + Math.max(0, serverNow() - s.at) / 1000 : s.pos;
  }

  /**
   * Apply `change` to the latest state and store it; retries when someone else wrote first.
   * `inPlaying`: the room whose music plays here (maybe in the background), not the open one.
   */
  async function update(change: (s: MusicState) => MusicState | null, inPlaying = false): Promise<boolean> {
    const bg = inPlaying && !playIsHere.value;
    const bus = bg ? app.bgBus(app.musicRoom) : chat.bus;
    if (!bus) return false;
    const latest = () => (bg ? app.musicBg[app.musicRoom] : chat.music) || null;
    for (let i = 0; i < 6; i++) {
      const cur = latest();
      const next = change(structuredClone(sanitizeMusic(cur?.value)));
      if (!next) return false;
      if (await bus.musicSet(cur?.ver || 0, next)) return true;
      if (!bus.connected()) break;
    }
    if (!bg) app.toast('Không cập nhật được hàng đợi nhạc, thử lại nhé');
    return false;
  }
  const startNext = (s: MusicState): MusicState => {
    const now = s.q.shift() || null;
    return { ...s, now, pos: 0, at: serverNow(), play: !!now };
  };

  /** Queue a song I picked; it also shows in the chat as a card from me (scores, "listen again?"). */
  async function add(info: VideoInfo) {
    const card = randId(14);
    const t: Track = { id: randId(8), v: info.v, t: clean(info.t, 200) || 'YouTube', c: clean(info.c, 100), by: identity.uid, n: app.myName, src: card };
    listening.value = true; // whoever picks a song wants to hear it
    const ok = await update((s) => {
      if (s.q.length >= MAX_QUEUE) { app.toast('Hàng đợi đã đầy (' + MAX_QUEUE + ' bài)'); return null; }
      s.q.push(t);
      return s.now ? s : startNext(s);
    });
    if (ok) chat.postSong({ v: t.v, t: t.t, c: t.c }, card);
    return ok;
  }
  /**
   * The room voted to hear a song card again: queue it, unless it already waits in the queue.
   * Playing now: it plays once more after this one ends (never cut short).
   */
  function again(card: Message) {
    const song = card.song;
    if (!song) return Promise.resolve(false);
    return update((s) => {
      if (s.q.some((x) => x.src === card.id) || s.q.length >= MAX_QUEUE) return null;
      s.q.push({ id: randId(8), v: song.v, t: song.t, c: song.c, by: card.uid, n: card.name, src: card.id });
      return s.now ? s : startNext(s);
    });
  }
  /** Where this song card's song waits in the queue (1 = next), or 0. */
  const queued = (cardId: string) => state.value.q.findIndex((x) => x.src === cardId) + 1;
  function remove(id: string) {
    return update((s) => {
      if (s.now?.id === id) return canRemove(s.now) ? startNext(s) : null;
      const t = s.q.find((x) => x.id === id);
      if (!t || !canRemove(t)) return null;
      s.q = s.q.filter((x) => x.id !== id);
      return s;
    });
  }
  /** Owner: play this one right after the current song. */
  function bump(id: string) {
    return update((s) => {
      const i = s.q.findIndex((x) => x.id === id);
      if (i <= 0 || !canBump.value) return null;
      s.q.unshift(...s.q.splice(i, 1));
      return s;
    });
  }
  function toggle() {
    return update((s) => {
      if (!s.now) return null;
      return { ...s, pos: position(s), at: serverNow(), play: !s.play };
    });
  }
  function seek(sec: number) {
    return update((s) => (s.now ? { ...s, pos: Math.max(0, sec), at: serverNow() } : null));
  }
  function skip() {
    return update((s) => (s.now ? startNext(s) : null));
  }
  /** Share the song's length, so every device can show it and notice when it is over. */
  function setLength(id: string, d: number) {
    return update((s) => {
      if (s.now?.id !== id || (s.now.d && Math.abs(s.now.d - d) < 2)) return null;
      s.now.d = Math.round(d);
      return s;
    }, true);
  }
  /** The open room's song is past its end (nobody's player said so): move on. */
  function expire(id: string) {
    return update((s) => (s.now?.id === id && s.play && s.now.d && position(s) > s.now.d + 3 ? startNext(s) : null));
  }
  /** The song `id` finished (or cannot play) here: move on, once, whoever notices first. */
  function ended(id: string) {
    return update((s) => (s.now?.id === id ? startNext(s) : null), true);
  }

  return { state, ver, listening, stop, playError, errorHere, blocked, kick, setLength, expire, playing, playIsHere, playRoomName, duration, slot, volume, setVolume, ownerUid, isOwner, canRemove, canControl, canBump, position, add, again, queued, remove, bump, toggle, seek, skip, ended };
});
