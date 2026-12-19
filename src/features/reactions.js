import { REACTIONS } from '../config.js';
import { state } from '../state.js';
import { me } from '../core/identity.js';
import { saveMsgs } from '../core/storage.js';
import { renderMessages } from '../ui/messages.js';

/** Set or clear one person's reaction on a message. Returns whether anything changed. */
export function mutateReact(id, e, u, n, on) {
  if (!REACTIONS.includes(e) || !u) return false;
  const m = state.messages.find((x) => x.id === id);
  if (!m) return false;
  m.reactions ||= {};
  const arr = (m.reactions[e] ||= []);
  const i = arr.findIndex((x) => x.u === u);
  let changed = false;
  if (on && i < 0) { arr.push({ u, n }); changed = true; }
  if (!on && i >= 0) { arr.splice(i, 1); changed = true; }
  if (!arr.length) delete m.reactions[e];
  return changed;
}

export function applyReact(id, e, u, n, on) {
  if (!mutateReact(id, e, u, n, on)) return;
  saveMsgs();
  renderMessages(false, true);
}

export function toggleReact(m, e) {
  const on = !(m.reactions?.[e] || []).some((x) => x.u === me.uid);
  applyReact(m.id, e, me.uid, me.name, on);
  state.act.sendReact?.({ id: m.id, e, u: me.uid, n: me.name, on });
}
