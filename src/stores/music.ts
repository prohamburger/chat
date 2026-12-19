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
import { useAccountStore } from './account';
import { useAppStore } from './app';
import { useChatStore } from './chat';

export interface Track { id: string; v: string; t: string; c: string; by: string; n: string }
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
  return { id: clean(o.id, 16) || randId(8), v: o.v, t: clean(o.t, 200) || 'YouTube', c: clean(o.c, 100), by: clean(o.by, 40), n: clean(o.n, 40) || 'Ẩn danh' };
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

  const state = computed(() => sanitizeMusic(chat.music?.value));
  const ver = computed(() => chat.music?.ver || 0);
  /** I chose to hear it in this room (browsers only start sound after a click). */
  const listening = ref(false);
  watch(() => chat.current?.r, () => { listening.value = false; duration.value = 0; }); // a new room: ask again
  /** Length of the song playing, once the player here knows it (0: unknown). */
  const duration = ref(0);
  /** Where the video frame sits: under the header's music bar, or in a screen corner. */
  const dock = ref<'header' | 'corner'>(localStorage.getItem('cn_music_dock') === 'corner' ? 'corner' : 'header');
  function setDock(d: 'header' | 'corner') { dock.value = d; localStorage.setItem('cn_music_dock', d); }
  /** The header's music bar, which the frame hangs below (none in layouts without it). */
  const anchor = shallowRef<HTMLElement | null>(null);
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

  /** Apply `change` to the latest state and store it; retries when someone else wrote first. */
  async function update(change: (s: MusicState) => MusicState | null): Promise<boolean> {
    const bus = chat.bus;
    if (!bus) return false;
    for (let i = 0; i < 6; i++) {
      const next = change(structuredClone(sanitizeMusic(chat.music?.value)));
      if (!next) return false;
      if (await bus.musicSet(ver.value, next)) return true;
      if (!bus.connected()) break;
    }
    app.toast('Không cập nhật được hàng đợi nhạc, thử lại nhé');
    return false;
  }
  const startNext = (s: MusicState): MusicState => {
    const now = s.q.shift() || null;
    return { ...s, now, pos: 0, at: serverNow(), play: !!now };
  };

  function add(info: VideoInfo) {
    const t: Track = { id: randId(8), v: info.v, t: clean(info.t, 200) || 'YouTube', c: clean(info.c, 100), by: identity.uid, n: app.myName };
    listening.value = true; // whoever picks a song wants to hear it
    return update((s) => {
      if (s.q.length >= MAX_QUEUE) { app.toast('Hàng đợi đã đầy (' + MAX_QUEUE + ' bài)'); return null; }
      s.q.push(t);
      return s.now ? s : startNext(s);
    });
  }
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
  /** The song `id` finished (or cannot play) here: move on, once, whoever notices first. */
  function ended(id: string) {
    return update((s) => (s.now?.id === id ? startNext(s) : null));
  }

  return { state, ver, listening, duration, dock, setDock, anchor, volume, setVolume, ownerUid, isOwner, canRemove, canControl, canBump, position, add, remove, bump, toggle, seek, skip, ended };
});
