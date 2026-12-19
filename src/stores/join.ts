/**
 * Joining a room with the owner's approval. The approval link (#j=<id>) holds no
 * key: the requester sends a one-time public key, the owner seals the room
 * {r, k, name} to it when approving. Guests keep their request so a later key
 * change (owner moved the room) reaches them too, or tells them they were removed.
 */
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { newIdentity, openFrom, sealTo } from '@/lib/account-crypto';
import { deriveRoom } from '@/lib/room-crypto';
import { clean } from '@/lib/text';
import type { Room } from '@/types';
import { api, ApiError } from '@/services/api';
import { identity } from '@/services/identity';
import { ding } from '@/services/sound';
import { useAccountStore } from './account';
import { useAppStore } from './app';

interface MyJoin { req: string; secret: string; priv: JsonWebKey; name: string; r?: string; reply?: string }
export interface JoinRequest { id: string; topic: string; name: string; uid: string; pub: string; email: string | null }
export interface Guest { id: string; name: string; uid: string; pub: string }

const KEY = 'cn_joins';
export const JOIN_PURPOSE = 'join';

export const useJoinStore = defineStore('join', () => {
  const app = useAppStore();
  const account = useAccountStore();
  const mine = ref<MyJoin[]>(JSON.parse(localStorage.getItem(KEY) || '[]'));
  const requests = ref<JoinRequest[]>([]);
  let onRoom: (from: string | null, to: Room) => void = () => {};
  const save = () => localStorage.setItem(KEY, JSON.stringify(mine.value));

  async function request(j: string, roomName: string) {
    const name = await app.ask({ title: 'Xin vào phòng' + (roomName ? ' "' + roomName + '"' : ''), text: 'Chủ phòng cần duyệt trước khi bạn đọc được tin nhắn. Tên của bạn:', value: app.myName, ok: 'Gửi yêu cầu' });
    if (!name) return;
    if (name !== app.myName && !account.user) app.setMyName(name);
    try {
      const eph = await newIdentity();
      const r = await api<{ req: string; secret: string }>('/join/' + j, 'POST', { name, uid: identity.uid, pub: eph.pub });
      mine.value.push({ req: r.req, secret: r.secret, priv: eph.priv, name: roomName });
      save();
      app.toast('Đã gửi yêu cầu, chờ chủ phòng duyệt');
    } catch (e) { app.toast((e as Error).message); }
  }

  /** Requester: check my requests (approved, rejected, moved to a new key, removed). */
  async function poll() {
    for (const x of [...mine.value]) {
      const drop = () => { mine.value = mine.value.filter((y) => y.req !== x.req); save(); };
      let s: { status: string; reply: string | null };
      try { s = await api('/join-status/' + x.req + '?s=' + encodeURIComponent(x.secret)); } catch (e) {
        if (e instanceof ApiError && e.status === 404) drop();
        continue;
      }
      if (s.status === 'rejected') { drop(); app.toast('Chủ phòng đã từ chối yêu cầu vào phòng' + (x.name ? ' "' + x.name + '"' : '')); continue; }
      if (s.status === 'removed') {
        drop();
        if (x.r && app.rooms.some((y) => y.r === x.r)) { app.removeRoom(x.r); app.toast('Bạn đã bị mời ra khỏi phòng' + (x.name ? ' "' + x.name + '"' : '')); }
        continue;
      }
      if (s.status !== 'approved' || !s.reply || s.reply === x.reply) continue;
      let v: { r: string; k: string; name: string };
      try { v = await openFrom(s.reply, x.priv, JOIN_PURPOSE); } catch { continue; }
      const room = app.upsertRoom({ r: clean(v.r, 40), k: clean(v.k, 80), name: clean(v.name, 40) || 'Phòng mới', t: Date.now() });
      const from = x.r && x.r !== room.r ? x.r : null;
      if (!x.r) app.toast('Bạn đã được duyệt vào phòng "' + room.name + '"');
      x.r = room.r; x.reply = s.reply; x.name = room.name;
      if (identity.account) drop(); else save(); // accounts get later key changes as account invites
      onRoom(from, room);
      if (from) app.removeRoom(from);
    }
  }

  /** Owner: requests waiting for me. */
  async function loadRequests() {
    if (account.stage !== 'ready') { requests.value = []; return; }
    const { requests: list } = await api<{ requests: JoinRequest[] }>('/join-requests');
    const old = new Set(requests.value.map((r) => r.id));
    const fresh = list.filter((r) => !old.has(r.id));
    requests.value = list;
    if (fresh.length) { ding(); app.toast(fresh[0].name + ' xin vào phòng' + (fresh.length > 1 ? ' (và ' + (fresh.length - 1) + ' người khác)' : '')); }
  }

  async function roomByTopic(topic: string) {
    for (const x of app.rooms) if (x.k && (await deriveRoom(x.r, x.k)).topic === topic) return x;
    return null;
  }

  async function decide(q: JoinRequest, approve: boolean) {
    try {
      let reply: string | undefined;
      if (approve) {
        const room = await roomByTopic(q.topic);
        if (!room) throw new Error('Không tìm thấy phòng trên máy này');
        reply = await sealTo(q.pub, { r: room.r, k: room.k, name: room.name }, JOIN_PURPOSE);
      }
      await api('/join-requests/' + q.id, 'POST', { approve, reply });
      requests.value = requests.value.filter((r) => r.id !== q.id);
      app.toast(approve ? 'Đã duyệt ' + q.name : 'Đã từ chối ' + q.name);
    } catch (e) { app.toast((e as Error).message); }
  }

  async function guests(topic: string): Promise<Guest[]> {
    return (await api<{ guests: Guest[] }>('/rooms/' + topic + '/guests')).guests;
  }

  function start(handler: (from: string | null, to: Room) => void) {
    onRoom = handler;
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      if (mine.value.length) poll().catch(() => {});
      loadRequests().catch(() => {});
    };
    tick();
    setInterval(tick, 10_000);
    document.addEventListener('visibilitychange', tick);
  }

  return { mine, requests, request, poll, loadRequests, decide, guests, start };
});
