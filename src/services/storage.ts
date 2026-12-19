import { MAX_MSGS } from '@/config';
import type { Message, Room } from '@/types';

/** Saved rooms, unread counts and my name live in localStorage (shared by tabs);
 * messages and the sync cursor live in sessionStorage (this tab only). */
export const KEYS = {
  rooms: 'cn_rooms',
  unread: 'cn_unread',
  name: 'cn_name',
  push: 'cn_push',
  msgs: (r: string) => 'cn_msgs_' + r,
  cursor: (r: string) => 'cn_seq_' + r,
};

function readJson<T>(store: Storage, key: string, fallback: T): T {
  try { return (JSON.parse(store.getItem(key) || 'null') as T) || fallback; } catch { return fallback; }
}

export const loadRooms = () => readJson<Room[]>(localStorage, KEYS.rooms, []);
export const saveRooms = (list: Room[]) => localStorage.setItem(KEYS.rooms, JSON.stringify(list.slice(0, 50)));

export const loadMsgs = (r: string) => readJson<Message[]>(sessionStorage, KEYS.msgs(r), []);
export function storeMsgs(r: string, list: Message[]) {
  try { sessionStorage.setItem(KEYS.msgs(r), JSON.stringify(list.slice(-MAX_MSGS))); } catch {}
}
export function dropRoomCache(r: string) {
  sessionStorage.removeItem(KEYS.msgs(r));
  sessionStorage.removeItem(KEYS.cursor(r));
}

/** Last server event seen for a room (sync cursor). */
export function loadCursor(r: string): number {
  const n = Number(sessionStorage.getItem(KEYS.cursor(r)));
  return Number.isInteger(n) && n > 0 ? n : 0;
}
export function saveCursor(r: string, n: number | null) {
  if (Number.isInteger(n) && (n as number) > 0) sessionStorage.setItem(KEYS.cursor(r), String(n));
}

export const loadUnread = () => readJson<Record<string, number>>(localStorage, KEYS.unread, {});
export const saveUnread = (u: Record<string, number>) => localStorage.setItem(KEYS.unread, JSON.stringify(u));
