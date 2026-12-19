import { clean } from './text';
import type { Room } from '../types';

export const defaultRoomName = (r: string) => 'Phòng ' + r.slice(0, 4).toUpperCase();

/** Room link format: #r=<room id>&k=<room key>[&n=<name>] */
export function parseHash(hash: string): { r: string; k: string; n: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const r = (p.get('r') || '').replace(/[^\w-]/g, '').slice(0, 40);
  const k = (p.get('k') || '').slice(0, 80);
  const n = clean(p.get('n') || '', 40).trim();
  return r && k ? { r, k, n } : null;
}

/** Link that needs the owner's approval: #j=<join id>[&n=<name>] (no key in it). */
export function parseJoin(hash: string): { j: string; n: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const j = p.get('j') || '';
  return /^[a-z0-9]{16}$/.test(j) ? { j, n: clean(p.get('n') || '', 40).trim() } : null;
}
export function joinLink(id: string, name: string, base: string): string {
  const p = new URLSearchParams({ j: id });
  if (name) p.set('n', name);
  return base + '#' + p.toString();
}

export function inviteLink(room: Pick<Room, 'r' | 'k' | 'name'>, base: string): string {
  const p = new URLSearchParams({ r: room.r, k: room.k });
  if (room.name) p.set('n', room.name);
  return base + '#' + p.toString();
}
