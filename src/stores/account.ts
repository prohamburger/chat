/**
 * Accounts (phase 2): Google sign-in, the account key, rooms kept in the
 * account (so every device has them), friends, invites, direct chats, room
 * owners and moving a room to a new key.
 *
 * Stages:
 *   guest  – not signed in; the app works exactly as before (link rooms).
 *   setup  – signed in on a new device, waiting for the account key (another
 *            device approves, or the recovery code).
 *   ready  – signed in with the account key.
 */
import { defineStore } from 'pinia';
import { computed, reactive, ref, watch } from 'vue';
import {
  aesKey, newIdentity, newRecoveryCode, open, openFromDevice, randomB64, recoveryKey, seal, sealForDevice, sealTo, sharedKey, type Identity,
} from '@/lib/account-crypto';
import { deriveRoom } from '@/lib/room-crypto';
import { clean, randId } from '@/lib/text';
import type { Room } from '@/types';
import { api, ApiError, setUnauthorizedHandler, TOKEN_KEY } from '@/services/api';
import { identity, useAccountIdentity } from '@/services/identity';
import { useAppStore } from './app';

export interface Me { id: string; email: string; name: string; avatarV: number; hasKeys: boolean }
export interface Person { id: string; name: string; avatarV: number; pub: string | null; email?: string }
interface Keys { pub: string | null; vault: string | null; recovery: string | null }
interface ServerRoom { topic: string; sealed: string; state: string; owner: string | null; kind: string; dmWith: string | null }
export interface RoomMeta { topic: string; owner: string | null; kind: string; dmWith: string | null }
interface SealedRoom { r: string; k: string; name: string; dm?: string }

const USER_KEY = 'cn_user';
const AK_KEY = 'cn_ak';
const TICK_MS = 20_000;

const sig = (x: Room) => x.k + '|' + x.name + '|' + (x.dm || '');

export const useAccountStore = defineStore('account', () => {
  const app = useAppStore();

  const config = ref<{ googleClientId: string; devLogin: boolean }>({ googleClientId: '', devLogin: false });
  const user = ref<Me | null>(readJson<Me>(USER_KEY));
  const ak = ref<string | null>(localStorage.getItem(AK_KEY));
  const keys = ref<Keys>({ pub: null, vault: null, recovery: null });
  let me: Identity | null = null; // identity key pair (private half from the vault)
  let akKey: CryptoKey | null = null;

  const ready = ref(false); // account key opened the vault and the identity is the account's
  const stage = computed<'guest' | 'setup' | 'ready'>(() => (!user.value ? 'guest' : ready.value ? 'ready' : 'setup'));
  const myUid = computed(() => (ready.value && user.value ? 'u_' + user.value.id : ''));
  const loginOpen = ref<false | 'login' | 'welcome'>(false);
  const accountOpen = ref(false);
  const recoveryShown = ref(''); // a freshly made recovery code to show once
  const busy = ref(false);

  const friends = ref<Person[]>([]);
  const incoming = ref<Person[]>([]);
  const outgoing = ref<Person[]>([]);
  const meta = reactive<Record<string, RoomMeta>>({}); // by room id (r)
  const avatars = reactive<Record<string, number>>({}); // chat uid -> avatar version
  const link = ref<{ code: string; priv: JsonWebKey } | null>(null);

  const topicCache = new Map<string, string>();
  async function topicOf(r: string, k: string) {
    const c = topicCache.get(r + '|' + k);
    if (c) return c;
    const t = (await deriveRoom(r, k)).topic;
    topicCache.set(r + '|' + k, t);
    return t;
  }

  function readJson<T>(key: string): T | null {
    try { return JSON.parse(localStorage.getItem(key) || 'null') as T; } catch { return null; }
  }
  function saveUser(u: Me | null) {
    user.value = u;
    if (u) { localStorage.setItem(USER_KEY, JSON.stringify(u)); avatars['u_' + u.id] = u.avatarV; } else localStorage.removeItem(USER_KEY);
  }
  function noteAvatar(uid: string, v: unknown) {
    const n = Number(v);
    if (uid.startsWith('u_') && Number.isInteger(n) && n >= 0) avatars[uid] = n;
  }
  const notePeople = (list: Person[]) => list.forEach((p) => noteAvatar('u_' + p.id, p.avatarV));

  /* ============================ start-up ============================ */

  /** Call once before rooms are opened. Returns true when the identity changed to the account's. */
  async function init(): Promise<boolean> {
    setUnauthorizedHandler(() => { if (user.value) signedOut('Phiên đăng nhập đã hết, hãy đăng nhập lại'); });
    api<{ googleClientId: string; devLogin: boolean }>('/config').then((c) => { config.value = c; }).catch(() => {});
    if (!user.value || !localStorage.getItem(TOKEN_KEY)) { if (user.value) saveUser(null); return false; }
    try {
      const r = await api<{ user: Me; keys: Keys }>('/me');
      saveUser(r.user);
      keys.value = r.keys;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return false;
      // Offline: carry on with what this device has; the sealed vault is needed to go on.
      return false;
    }
    return unlock();
  }

  /** With the account key, open the vault and become the account's identity. */
  async function unlock(): Promise<boolean> {
    if (!user.value || !ak.value || !keys.value.vault) return false;
    try {
      akKey = await aesKey(ak.value);
      const v = await open<{ priv: JsonWebKey }>(akKey, keys.value.vault);
      me = { pub: keys.value.pub || '', priv: v.priv };
    } catch {
      // The key does not open this account's vault (keys were reset elsewhere).
      ak.value = null; akKey = null; me = null; ready.value = false;
      localStorage.removeItem(AK_KEY);
      return false;
    }
    await useAccountIdentity(user.value.id, ak.value);
    if (user.value.name && user.value.name !== app.myName) app.setMyName(user.value.name);
    ready.value = true;
    startTicking();
    await syncRooms();
    tick();
    return true;
  }

  /* ============================ signing in / out ============================ */

  async function signIn(path: string, body: Record<string, unknown>) {
    busy.value = true;
    try {
      const r = await api<{ token: string; user: Me; keys: Keys }>(path, 'POST', { ...body, device: deviceName() });
      localStorage.setItem(TOKEN_KEY, r.token);
      saveUser(r.user);
      keys.value = r.keys;
      loginOpen.value = false;
      if (!r.keys.pub) await createKeys(false);
      else if (!(await unlock())) { /* stage "setup": the dialog asks how to get the key */ }
      afterIdentityChange();
    } catch (e) {
      app.toast((e as Error).message || 'Không đăng nhập được');
    } finally {
      busy.value = false;
    }
  }
  const loginGoogle = (credential: string) => signIn('/auth/google', { credential });
  const loginDev = (email: string, name: string) => signIn('/auth/dev', { email, name });

  /** First device (or a reset): make the account key, identity and recovery code. */
  async function createKeys(reset: boolean) {
    const u = user.value!;
    const newAk = randomB64(32);
    const id = await newIdentity();
    const code = newRecoveryCode();
    const k = await aesKey(newAk);
    const vault = await seal(k, { priv: id.priv });
    const recovery = await seal(await recoveryKey(code, u.id), { ak: newAk });
    await api('/me/keys', 'PUT', { pub: id.pub, vault, recovery, reset });
    keys.value = { pub: id.pub, vault, recovery };
    ak.value = newAk;
    localStorage.setItem(AK_KEY, newAk);
    saveUser({ ...u, hasKeys: true });
    recoveryShown.value = code;
    await unlock();
  }

  async function newRecovery() {
    if (!ak.value || !user.value) return;
    const code = newRecoveryCode();
    const recovery = await seal(await recoveryKey(code, user.value.id), { ak: ak.value });
    await api('/me/recovery', 'PUT', { recovery });
    keys.value.recovery = recovery;
    recoveryShown.value = code;
  }

  async function useRecovery(code: string): Promise<boolean> {
    if (!user.value || !keys.value.recovery) return false;
    busy.value = true;
    try {
      const { ak: key } = await open<{ ak: string }>(await recoveryKey(code, user.value.id), keys.value.recovery);
      return await gotAccountKey(key);
    } catch {
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function gotAccountKey(key: string): Promise<boolean> {
    ak.value = key;
    localStorage.setItem(AK_KEY, key);
    const ok = await unlock();
    if (ok) { link.value = null; afterIdentityChange(); app.toast('Đã mở khoá tài khoản trên thiết bị này'); }
    return ok;
  }

  /** New device: ask a signed-in device for the account key. Resolves when it arrives (or is cancelled). */
  async function requestLink() {
    const eph = await newIdentity();
    const { code } = await api<{ code: string }>('/link', 'POST', { pub: eph.pub });
    link.value = { code, priv: eph.priv };
    const started = Date.now();
    while (link.value?.code === code && Date.now() - started < 10 * 60_000) {
      await new Promise((r) => setTimeout(r, 2500));
      if (link.value?.code !== code) return;
      try {
        const { reply } = await api<{ reply: string | null }>('/link/' + code);
        if (reply) { await gotAccountKey(await openFromDevice(reply, eph.priv)); return; }
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) break;
      }
    }
    if (link.value?.code === code) { link.value = null; app.toast('Mã đã hết hạn, thử lại'); }
  }
  const cancelLink = () => { link.value = null; };

  /** Existing device: approve new devices that asked for the key. */
  const asked = new Set<string>();
  async function checkLinks() {
    if (!ready.value || !ak.value) return;
    const { links } = await api<{ links: { code: string; pub: string }[] }>('/link-pending');
    for (const l of links) {
      if (asked.has(l.code)) continue;
      asked.add(l.code);
      const ok = await app.ask({
        title: 'Thiết bị mới đăng nhập',
        text: 'Một thiết bị vừa đăng nhập tài khoản của bạn và hiện mã ' + l.code.slice(0, 3) + ' ' + l.code.slice(3) + '. Nếu đúng là bạn, bấm Cho phép để thiết bị đó đọc được các phòng của bạn.',
        ok: 'Cho phép', input: false,
      });
      if (ok) {
        await api('/link/' + l.code, 'POST', { reply: await sealForDevice(ak.value, l.pub) });
        app.toast('Đã cho phép thiết bị mới');
      }
    }
  }

  /** Start over without the old key: rooms kept in the account become unreadable and are dropped. */
  async function resetKeys() {
    const ok = await app.ask({
      title: 'Tạo khoá mới?',
      text: 'Danh sách phòng đã lưu trong tài khoản sẽ bị xoá (các phòng vẫn còn trên những thiết bị khác của bạn). Chỉ làm vậy khi bạn mất cả thiết bị cũ lẫn mã khôi phục.',
      ok: 'Tạo khoá mới', danger: true, input: false,
    });
    if (!ok) return;
    link.value = null;
    await createKeys(true);
    afterIdentityChange();
  }

  async function logout() {
    try { await api('/auth/logout', 'POST'); } catch {}
    signedOut('');
  }
  function signedOut(message: string) {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(AK_KEY);
    saveUser(null);
    // The rooms belong to the account: take them off this device too.
    localStorage.removeItem('cn_rooms');
    localStorage.removeItem('cn_unread');
    if (message) sessionStorage.setItem('cn_flash', message);
    location.hash = '';
    location.reload();
  }

  let onIdentityChange: () => void = () => {};
  function setIdentityChangeHandler(f: () => void) { onIdentityChange = f; }
  function afterIdentityChange() { if (identity.account) onIdentityChange(); }

  /* ============================ profile and devices ============================ */

  async function updateProfile(p: { name?: string; avatar?: string | null }) {
    const r = await api<{ user: Me }>('/me', 'PUT', p);
    saveUser(r.user);
    if (p.name) app.setMyName(r.user.name);
    onIdentityChange();
  }
  async function sessions() {
    return (await api<{ sessions: { id: string; device: string; createdAt: number; lastSeen: number; current: boolean }[] }>('/sessions')).sessions;
  }
  const endSession = (id: string) => api('/sessions/' + id, 'DELETE');

  /* ============================ rooms in the account ============================ */

  let synced = new Map<string, string>(); // r -> signature the server has
  const created = new Set<string>(); // rooms made here while signed in: I own them
  let pulling = false;

  function markCreated(r: string) { created.add(r); }

  async function pushRoom(x: Room) {
    const topic = await topicOf(x.r, x.k);
    const body: Record<string, unknown> = { sealed: await seal(akKey!, { r: x.r, k: x.k, name: x.name, dm: x.dm } satisfies SealedRoom) };
    if (created.has(x.r)) body.create = true;
    if (x.dm) { body.kind = 'dm'; body.dmWith = x.dm; }
    try {
      await api('/rooms/' + topic, 'PUT', body);
      synced.set(x.r, sig(x));
      created.delete(x.r);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        app.toast(e.message);
        if (/mời ra khỏi|hai người khác/.test(e.message)) app.removeRoom(x.r);
      }
    }
  }

  /** Two-way: rooms from the account onto this device, this device's rooms into the account. */
  async function syncRooms() {
    if (!ready.value || pulling) return;
    pulling = true;
    try {
      const { rooms } = await api<{ rooms: ServerRoom[] }>('/rooms');
      const next = new Map<string, string>();
      for (const s of rooms) {
        let x: SealedRoom;
        try { x = await open<SealedRoom>(akKey!, s.sealed); } catch { continue; }
        topicCache.set(x.r + '|' + x.k, s.topic);
        meta[x.r] = { topic: s.topic, owner: s.owner, kind: s.kind, dmWith: s.dmWith };
        const local = app.rooms.find((y) => y.r === x.r);
        if (s.state === 'removed') {
          if (local) { app.removeRoom(x.r); app.toast('Bạn đã bị mời ra khỏi phòng "' + local.name + '"'); }
          await api('/rooms/' + s.topic, 'DELETE').catch(() => {});
          continue;
        }
        if (!local) app.upsertRoom({ r: x.r, k: x.k, name: x.name, dm: x.dm, t: 0 });
        else if (local.k === x.k && !local.renamedAt && local.name !== x.name && synced.has(x.r)) app.upsertRoom({ r: x.r, name: x.name });
        next.set(x.r, sig({ r: x.r, k: x.k, name: x.name, dm: x.dm }));
      }
      synced = next;
    } finally {
      pulling = false;
    }
    await pushLocalChanges();
  }

  async function pushLocalChanges() {
    if (!ready.value || pulling) return;
    const now = new Map(app.rooms.filter((x) => x.k).map((x) => [x.r, x]));
    for (const [r, x] of now) if (synced.get(r) !== sig(x)) await pushRoom(x);
    for (const r of [...synced.keys()]) {
      if (now.has(r)) continue;
      const t = meta[r]?.topic;
      synced.delete(r);
      if (t) await api('/rooms/' + t, 'DELETE').catch(() => {});
      delete meta[r];
    }
  }
  watch(() => app.rooms.map((x) => x.r + '|' + sig(x)).join('\n'), () => { if (ready.value) pushLocalChanges(); });

  async function roomMembers(room: Room) {
    const topic = await topicOf(room.r, room.k);
    if (synced.get(room.r) !== sig(room)) await pushRoom(room); // just made or joined here
    const r = await api<{ owner: string | null; kind: string; members: Person[] }>('/rooms/' + topic + '/members');
    notePeople(r.members);
    meta[room.r] = { ...(meta[room.r] || { dmWith: null }), topic, owner: r.owner, kind: r.kind };
    return r;
  }
  async function claimRoom(room: Room) {
    const topic = await topicOf(room.r, room.k);
    await api('/rooms/' + topic + '/claim', 'POST');
    app.toast('Bạn đã là chủ phòng');
  }

  /** Seal a room for another person (they open it with their private key and my public key). */
  async function sealFor(p: Person, x: SealedRoom) {
    if (!p.pub || !me) throw new Error('Người này chưa thiết lập khoá');
    return seal(await sharedKey(me.priv, p.pub, 'invite'), x);
  }

  async function inviteFriends(room: Room, people: Person[]) {
    const topic = await topicOf(room.r, room.k);
    await pushRoom(room); // the server checks I am in it
    let n = 0;
    for (const p of people) {
      try {
        await api('/invites', 'POST', { to: p.id, topic, sealed: await sealFor(p, { r: room.r, k: room.k, name: room.name }) });
        n++;
      } catch (e) { app.toast(p.name + ': ' + (e as Error).message); }
    }
    if (n) app.toast('Đã thêm ' + n + ' người vào phòng');
  }

  /**
   * Owner: give the room a new key (and so a new link). Everyone kept gets the
   * new key in a sealed invite; people removed, and anyone holding only the old
   * link, are left in the old room. History stays in the old room.
   */
  async function moveRoom(room: Room, removeIds: string[], removeGuests: string[] = []): Promise<Room | null> {
    if (!user.value) return null;
    const { members } = await roomMembers(room);
    const next: SealedRoom = { r: randId(10), k: randId(16), name: room.name };
    const topic = await topicOf(room.r, room.k);
    const newTopic = await topicOf(next.r, next.k);
    const invites = [];
    for (const p of members) {
      if (p.id === user.value.id || removeIds.includes(p.id) || !p.pub) continue;
      invites.push({ to: p.id, sealed: await sealFor(p, next) });
    }
    // Guests approved through the join link get the new key sealed to their one-time key.
    const { guests: list } = await api<{ guests: { id: string; pub: string }[] }>('/rooms/' + topic + '/guests');
    const guests = [];
    for (const g of list) if (!removeGuests.includes(g.id)) guests.push({ id: g.id, reply: await sealTo(g.pub, next, 'join') });
    await api('/rooms/' + topic + '/move', 'POST', { newTopic, remove: removeIds, invites, guests, removeGuests });
    const moved = app.upsertRoom({ r: next.r, k: next.k, name: next.name, t: Date.now() });
    app.removeRoom(room.r);
    return moved;
  }

  /* ============================ friends ============================ */

  async function loadFriends() {
    const r = await api<{ friends: Person[]; incoming: Person[]; outgoing: Person[] }>('/friends');
    friends.value = r.friends; incoming.value = r.incoming; outgoing.value = r.outgoing;
    notePeople([...r.friends, ...r.incoming, ...r.outgoing]);
  }
  async function addFriend(email: string) {
    try {
      const r = await api<{ status: string; user: Person }>('/friends', 'POST', { email });
      app.toast(r.status === 'accepted' ? 'Đã kết bạn với ' + r.user.name : 'Đã gửi lời mời kết bạn tới ' + r.user.name);
      await loadFriends();
      return true;
    } catch (e) {
      app.toast((e as Error).message);
      return false;
    }
  }
  async function acceptFriend(p: Person) { await api('/friends/' + p.id + '/accept', 'POST'); await loadFriends(); }
  async function removeFriend(p: Person) { await api('/friends/' + p.id, 'DELETE'); await loadFriends(); }

  /** Open (or start) the direct chat with a friend. */
  async function openDm(p: Person): Promise<Room | null> {
    const existing = app.rooms.find((x) => x.dm === p.id) || app.rooms.find((x) => meta[x.r]?.dmWith === p.id);
    if (existing) return existing;
    const x: SealedRoom = { r: randId(10), k: randId(16), name: p.name, dm: p.id };
    const topic = await topicOf(x.r, x.k);
    try {
      await api('/rooms/' + topic, 'PUT', { sealed: await seal(akKey!, x), kind: 'dm', dmWith: p.id });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // They started one first: their invite has the key.
        await processInvites();
        await syncRooms();
        const found = app.rooms.find((y) => y.dm === p.id);
        if (found) return found;
        app.toast('Đang chờ lời mời của ' + p.name + ', thử lại sau ít giây');
        return null;
      }
      throw e;
    }
    synced.set(x.r, sig(x as Room));
    await api('/invites', 'POST', { to: p.id, topic, sealed: await sealFor(p, { ...x, name: user.value!.name, dm: user.value!.id }) });
    return app.upsertRoom({ r: x.r, k: x.k, name: x.name, dm: x.dm, t: Date.now() });
  }

  /* ============================ invites ============================ */

  let onMoved: (from: string, to: Room) => void = () => {};
  function setMovedHandler(f: (from: string, to: Room) => void) { onMoved = f; }

  async function processInvites() {
    if (!ready.value || !me) return;
    const { invites } = await api<{ invites: { id: string; kind: string; topic: string; sealed: string; from: Person }[] }>('/invites');
    for (const inv of invites) {
      noteAvatar('u_' + inv.from.id, inv.from.avatarV);
      let x: SealedRoom | null = null;
      try { if (inv.from.pub) x = await open<SealedRoom>(await sharedKey(me.priv, inv.from.pub, 'invite'), inv.sealed); } catch {}
      if (x && typeof x.r === 'string' && typeof x.k === 'string') {
        const room: Room = { r: clean(x.r, 40), k: clean(x.k, 80), name: clean(x.name || '', 40) || 'Phòng mới', ...(x.dm ? { dm: clean(x.dm, 20) } : {}) };
        if (inv.kind === 'move') {
          const old = await findByTopic(inv.topic);
          const added = app.upsertRoom({ ...room, t: Date.now() });
          if (old) { onMoved(old.r, added); app.removeRoom(old.r); }
          app.toast('Phòng "' + room.name + '" đã được chủ phòng đổi khoá');
        } else if (!app.rooms.some((y) => y.r === room.r)) {
          app.upsertRoom({ ...room, t: Date.now() });
          app.toast(room.dm ? inv.from.name + ' bắt đầu trò chuyện với bạn' : inv.from.name + ' đã thêm bạn vào phòng "' + room.name + '"');
        }
      }
      await api('/invites/' + inv.id, 'DELETE').catch(() => {});
    }
  }
  async function findByTopic(topic: string) {
    for (const x of app.rooms) if (x.k && (await topicOf(x.r, x.k)) === topic) return x;
    return null;
  }

  /* ============================ background refresh ============================ */

  let timer: ReturnType<typeof setInterval> | undefined;
  let ticking = false;
  async function tick() {
    if (!ready.value || ticking || document.visibilityState !== 'visible') return;
    ticking = true;
    try {
      await processInvites();
      await syncRooms();
      await loadFriends();
      await checkLinks();
    } catch {} finally { ticking = false; }
  }
  function startTicking() {
    if (timer) return;
    timer = setInterval(tick, TICK_MS);
    addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
  }

  return {
    config, user, stage, ready, myUid, keys, busy, loginOpen, accountOpen, recoveryShown, link,
    friends, incoming, outgoing, meta, avatars,
    init, loginGoogle, loginDev, logout, useRecovery, requestLink, cancelLink, resetKeys, newRecovery,
    updateProfile, sessions, endSession, noteAvatar,
    markCreated, syncRooms, roomMembers, claimRoom, inviteFriends, moveRoom,
    loadFriends, addFriend, acceptFriend, removeFriend, openDm, processInvites, tick,
    setIdentityChangeHandler, setMovedHandler,
  };
});

function deviceName(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Thiết bị';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return (br ? br + ' · ' : '') + os;
}
