/**
 * Who I am. Every tab of a browser is the same person.
 *  - uid: one per browser (localStorage); signed in, one per account.
 *  - secret: proves "this message is mine" to the server (recall).
 *  - device: one per browser; push notifications are per device.
 */
import { randId } from '@/lib/text';
import { hex, sha256 } from '@/lib/crypto';

export const identity = { uid: '', secret: '', device: '', account: false };

/**
 * Signed in with the account key available: every device of the account is the
 * same person ("u_" + user id) and can recall its messages (secret from the key).
 */
export async function useAccountIdentity(userId: string, accountKey: string) {
  identity.uid = 'u_' + userId;
  identity.secret = hex(await sha256('chat-nhanh-recall|' + accountKey));
  identity.account = true;
}

export function initIdentity() {
  // Older versions kept a guest identity per tab (sessionStorage): carry it over once.
  identity.uid = localStorage.getItem('cn_uid') || sessionStorage.getItem('cn_uid') || randId(12);
  identity.secret = localStorage.getItem('cn_sec') || sessionStorage.getItem('cn_sec') || randId(24);
  identity.device = localStorage.getItem('cn_device') || randId(16);
  localStorage.setItem('cn_uid', identity.uid);
  localStorage.setItem('cn_sec', identity.secret);
  localStorage.setItem('cn_device', identity.device);
}

/** Secret for one of my messages; the server stores only its hash (`own`). */
export async function ownership(msgId: string): Promise<{ secret: string; own: string }> {
  const secret = hex(await sha256(identity.secret + ':' + msgId));
  return { secret, own: hex(await sha256(secret)) };
}
