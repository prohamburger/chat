import { state } from '../state.js';
import { me } from '../core/identity.js';
import { saveMsgs } from '../core/storage.js';
import { renderMessages } from '../ui/messages.js';

export function applyReact(id, e, u, n, on) {
  const m = state.messages.find((x) => x.id === id);
  if (!m || !u) return;
  m.reactions ||= {};
  const arr = (m.reactions[e] ||= []);
  const i = arr.findIndex((x) => x.u === u);
  if (on && i < 0) arr.push({ u, n });
  if (!on && i >= 0) arr.splice(i, 1);
  if (!arr.length) delete m.reactions[e];
  saveMsgs();
  renderMessages(false, true);
}

export function toggleReact(m, e) {
  const on = !(m.reactions?.[e] || []).some((x) => x.u === me.uid);
  applyReact(m.id, e, me.uid, me.name, on);
  state.act.sendReact?.({ id: m.id, e, u: me.uid, n: me.name, on });
}
