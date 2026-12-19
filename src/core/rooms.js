import { clean } from '../utils/text.js';

export const defaultRoomName = (r) => 'Phòng ' + r.slice(0, 4).toUpperCase();

/** Room link format: #r=<room id>&k=<room key>[&n=<name>] */
export function parseHash(hash = location.hash) {
  const p = new URLSearchParams(hash.slice(1));
  const r = (p.get('r') || '').replace(/[^\w-]/g, '').slice(0, 40);
  const k = (p.get('k') || '').slice(0, 80);
  const n = clean(p.get('n') || '', 40).trim();
  return r && k ? { r, k, n } : null;
}

export function inviteLink(room, base = location.origin + location.pathname) {
  const p = new URLSearchParams({ r: room.r, k: room.k });
  if (room.name) p.set('n', room.name);
  return base + '#' + p.toString();
}
