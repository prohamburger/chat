/**
 * Who this tab is.
 *  - uid: one per tab (sessionStorage survives reloads of the same tab), so
 *    several tabs in one browser are separate members.
 *  - secret: per tab too; proves "this message is mine" to the server (recall).
 *  - device: one per browser (localStorage); push notifications are per device.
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

export function initIdentity(onUidChange: () => void) {
  identity.uid = sessionStorage.getItem('cn_uid') || '';
  identity.secret = sessionStorage.getItem('cn_sec') || '';
  identity.device = localStorage.getItem('cn_device') || '';
  if (!identity.uid) { identity.uid = randId(12); sessionStorage.setItem('cn_uid', identity.uid); }
  if (!identity.secret) { identity.secret = randId(24); sessionStorage.setItem('cn_sec', identity.secret); }
  if (!identity.device) { identity.device = randId(16); localStorage.setItem('cn_device', identity.device); }

  // "Duplicate tab" copies sessionStorage: the newer tab takes a fresh identity.
  if (!('BroadcastChannel' in window)) return;
  const chan = new BroadcastChannel('cn_uid');
  const born = Date.now() + Math.random();
  chan.onmessage = (e) => {
    if (identity.account) return; // an account is one person in every tab
    const d = e.data || {};
    if (d.uid !== identity.uid) return;
    if (d.q) chan.postMessage({ uid: identity.uid, born });
    else if (d.born < born) {
      identity.uid = randId(12);
      identity.secret = randId(24);
      sessionStorage.setItem('cn_uid', identity.uid);
      sessionStorage.setItem('cn_sec', identity.secret);
      onUidChange();
    }
  };
  chan.postMessage({ uid: identity.uid, q: 1 });
}

/** Secret for one of my messages; the server stores only its hash (`own`). */
export async function ownership(msgId: string): Promise<{ secret: string; own: string }> {
  const secret = hex(await sha256(identity.secret + ':' + msgId));
  return { secret, own: hex(await sha256(secret)) };
}
