/**
 * Unread badges for the other saved rooms: one listen-only socket each
 * (invisible to the room, receives kept events from "now" on).
 */
import { BG_ROOMS_MAX } from '../config.js';
import { state } from '../state.js';
import { me } from '../core/identity.js';
import { sanitizeMsg } from '../core/message.js';
import { loadMsgs, loadRooms, loadUnread, setRoomUnread, storeMsgs } from '../core/storage.js';
import { createServerBus } from './server-bus.js';
import { renderRooms } from '../ui/rooms-list.js';
import { updateTitle } from '../ui/badge.js';

const bgBuses = new Map(); // room id -> listen-only bus

export function syncBackgroundRooms() {
  const want = new Map(loadRooms().filter((x) => x.k && x.r !== state.current?.r).slice(0, BG_ROOMS_MAX).map((x) => [x.r, x]));
  for (const [r, b] of bgBuses) if (!want.has(r)) { b.close(); bgBuses.delete(r); }
  for (const [r, x] of want) {
    if (bgBuses.has(r)) continue;
    bgBuses.set(r, createServerBus(r, x.k, { onEvent: (t, d) => onBackground(r, t, d) }, { listen: true, after: null }));
  }
}

function onBackground(r, t, d) {
  if (t !== 'msg' || state.current?.r === r) return;
  const m = sanitizeMsg(d);
  if (!m) return;
  // Cache it so the room opens instantly; the full history is synced on entering.
  const list = loadMsgs(r);
  if (list.some((x) => x.id === m.id)) return;
  list.push(m);
  list.sort((a, b) => a.ts - b.ts);
  storeMsgs(r, list);
  if (m.uid === me.uid) return;
  setRoomUnread(r, (loadUnread()[r] || 0) + 1);
  renderRooms();
  updateTitle();
}
