import { MAX_MSGS } from '../config.js';
import { state } from '../state.js';

/** Saved rooms and unread counts live in localStorage (shared by tabs);
 * messages live in sessionStorage (this tab only). */
const K = {
  rooms: 'cn_rooms',
  unread: 'cn_unread',
  msgs: (r) => 'cn_msgs_' + r,
  cursor: (r) => 'cn_seq_' + r,
};
export const STORAGE_KEYS = K;

const readJson = (store, key, fallback) => {
  try { return JSON.parse(store.getItem(key)) || fallback; } catch { return fallback; }
};

/* rooms */
export const loadRooms = () => readJson(localStorage, K.rooms, []);
export function saveRooms(list) { localStorage.setItem(K.rooms, JSON.stringify(list.slice(0, 50))); }
export function upsertRoom(r) {
  const list = loadRooms();
  const i = list.findIndex((x) => x.r === r.r);
  if (i >= 0) list[i] = { ...list[i], ...r }; else list.unshift(r);
  saveRooms(list);
  return list.find((x) => x.r === r.r);
}
export function removeRoom(r) {
  saveRooms(loadRooms().filter((x) => x.r !== r));
  sessionStorage.removeItem(K.msgs(r));
  sessionStorage.removeItem(K.cursor(r));
  setRoomUnread(r, 0);
}

/* messages */
export const loadMsgs = (r) => readJson(sessionStorage, K.msgs(r), []);
export function storeMsgs(r, list) {
  try { sessionStorage.setItem(K.msgs(r), JSON.stringify(list.slice(-MAX_MSGS))); } catch {}
}
/** Persist the open room's messages (sorted, trimmed). */
export function saveMsgs() {
  if (!state.current) return;
  state.messages.sort((a, b) => a.ts - b.ts);
  if (state.messages.length > MAX_MSGS) state.messages = state.messages.slice(-MAX_MSGS);
  storeMsgs(state.current.r, state.messages);
}

/** Last server event seen for a room (sync cursor); kept with the message cache. */
export function loadCursor(r) {
  const n = Number(sessionStorage.getItem(K.cursor(r)));
  return Number.isInteger(n) && n > 0 ? n : 0;
}
export function saveCursor(r, n) {
  if (Number.isInteger(n) && n > 0) sessionStorage.setItem(K.cursor(r), String(n));
}

/* unread counts per room */
export const loadUnread = () => readJson(localStorage, K.unread, {});
export function setRoomUnread(r, n) {
  const u = loadUnread();
  if (n > 0) u[r] = n; else delete u[r];
  localStorage.setItem(K.unread, JSON.stringify(u));
}
