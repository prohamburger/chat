/**
 * Unread badges for the other saved rooms. Only the open room has a full
 * connection; other saved rooms keep a listen-only relay subscription (the
 * first few of the room's relays; senders publish to all of them).
 */
import { BG_RELAYS, BG_ROOMS_MAX } from '../config.js';
import { state } from '../state.js';
import { me } from '../core/identity.js';
import { sanitizeMsg } from '../core/message.js';
import { loadMsgs, loadRooms, loadUnread, setRoomUnread, storeMsgs } from '../core/storage.js';
import { createRelayBus } from './relay-bus.js';
import { renderRooms } from '../ui/rooms-list.js';
import { updateTitle } from '../ui/badge.js';

const bgBuses = new Map(); // room id -> listen-only bus

export function syncBackgroundRooms() {
  const want = new Map(loadRooms().filter((x) => x.k && x.r !== state.current?.r).slice(0, BG_ROOMS_MAX).map((x) => [x.r, x]));
  for (const [r, b] of bgBuses) if (!want.has(r)) { b.close(); bgBuses.delete(r); }
  for (const [r, x] of want) if (!bgBuses.has(r)) bgBuses.set(r, createRelayBus(r, x.k, (t, d) => onBackground(r, t, d), BG_RELAYS));
}

function onBackground(r, t, d) {
  if (t !== 'msg' || state.current?.r === r) return;
  const m = sanitizeMsg(d);
  if (!m) return;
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
