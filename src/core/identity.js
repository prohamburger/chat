import { randId } from '../utils/text.js';
import { state } from '../state.js';

/** Who this tab is. One identity per tab (sessionStorage survives reloads of
 * the same tab), so several tabs in one browser are separate members. */
export const me = { uid: '', name: '' };

export const helloPayload = () => ({
  uid: me.uid,
  name: me.name,
  room: state.current?.name,
  roomRenamedAt: state.current?.renamedAt || 0,
});

export function setMyName(name) {
  me.name = name;
  localStorage.setItem('cn_name', name);
}

export function initIdentity() {
  me.name = localStorage.getItem('cn_name') || '';
  me.uid = sessionStorage.getItem('cn_uid');
  if (!me.uid) { me.uid = randId(12); sessionStorage.setItem('cn_uid', me.uid); }

  // "Duplicate tab" copies sessionStorage: the newer tab takes a fresh id.
  if (!('BroadcastChannel' in window)) return;
  const chan = new BroadcastChannel('cn_uid');
  const born = Date.now() + Math.random();
  chan.onmessage = (e) => {
    const d = e.data || {};
    if (d.uid !== me.uid) return;
    if (d.q) chan.postMessage({ uid: me.uid, born });
    else if (d.born < born) {
      me.uid = randId(12);
      sessionStorage.setItem('cn_uid', me.uid);
      state.act.sendHello?.(helloPayload());
    }
  };
  chan.postMessage({ uid: me.uid, q: 1 });
}
