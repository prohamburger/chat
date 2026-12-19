import { state } from '../state.js';
import { $, toast } from '../utils/dom.js';
import { me } from '../core/identity.js';
import { msgPreview } from '../core/message.js';

export function setReply(m) {
  state.replyTo = m ? { id: m.id, name: m.name, text: msgPreview(m).slice(0, 200) } : null;
  $('replyBar').hidden = !state.replyTo;
  if (!m) return;
  $('replyWho').textContent = 'Trả lời ' + (m.uid === me.uid ? 'chính bạn' : m.name);
  $('replyText').textContent = msgPreview(m).replace(/\s+/g, ' ');
  $('input').focus();
}

/** Scroll to a message and flash it (clicking a quote). */
export function jumpTo(id) {
  const row = [...$('messages').querySelectorAll('.msg')].find((x) => x.dataset.id === id);
  if (!row) { toast('Tin nhắn gốc không còn trong lịch sử'); return; }
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.remove('flash');
  void row.offsetWidth; // restart the animation
  row.classList.add('flash');
}
