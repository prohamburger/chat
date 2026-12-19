/** Composer: typing, sending, emoji/sticker buttons, paste and drag-and-drop of images. */
import { state } from '../state.js';
import { $ } from '../utils/dom.js';
import { clean, randId } from '../utils/text.js';
import { me } from '../core/identity.js';
import { fallbackText } from '../core/message.js';
import { saveMsgs } from '../core/storage.js';
import { STICKER_BY_ID } from '../features/stickers.js';
import { sendImages } from '../features/images.js';
import { setReply } from '../features/reply.js';
import { closePicker, isPickerOpen, openPicker } from '../features/emoji-picker.js';
import { renderMessages } from './messages.js';
import { resetSearch } from './search.js';
import { closeLightbox, isLightboxOpen } from './lightbox.js';

let lastTypingSent = 0;

export function autosize() {
  const t = $('input');
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight, 160) + 'px';
}
export function updateSendBtn() { $('sendBtn').disabled = !$('input').value.trim(); }

/** Add a message from me to the open room and broadcast it. */
export function postMessage(extra) {
  const m = { id: randId(14), uid: me.uid, name: me.name, text: '', ts: Date.now(), reactions: {}, ...extra };
  m.text = fallbackText(m);
  if (state.replyTo) m.re = state.replyTo;
  setReply(null);
  closePicker();
  state.messages.push(m);
  saveMsgs();
  state.act.sendMsg?.(m);
  stopTyping();
  if (state.searchQ) resetSearch();
  renderMessages(true);
}

export function send() {
  const inp = $('input');
  const text = clean(inp.value, 4000);
  if (!text.trim() || !state.current) return;
  postMessage({ text: text.replace(/^\n+|\s+$/g, '') });
  inp.value = '';
  autosize(); updateSendBtn();
}

export function sendSticker(id) {
  if (STICKER_BY_ID.has(id) && state.current) postMessage({ st: id });
}

function stopTyping() {
  if (!lastTypingSent) return;
  lastTypingSent = 0;
  state.act.sendTyping?.(false);
}
function onTypingInput() {
  const now = Date.now();
  const has = !!$('input').value.trim();
  if (has && now - lastTypingSent > 3000) { lastTypingSent = now; state.act.sendTyping?.(true); }
  if (!has) stopTyping();
}

export function bindComposer() {
  const input = $('input');
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    else if (e.key === 'Escape' && isPickerOpen()) { e.preventDefault(); closePicker(); }
    else if (e.key === 'Escape' && state.replyTo) { e.preventDefault(); setReply(null); }
  });
  input.addEventListener('input', () => { autosize(); updateSendBtn(); onTypingInput(); });
  input.addEventListener('blur', stopTyping);
  input.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.items || [])]
      .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
      .map((i) => i.getAsFile());
    if (files.length) { e.preventDefault(); sendImages(files); }
  });
  $('sendBtn').addEventListener('click', send);
  $('replyCancel').addEventListener('click', () => { setReply(null); input.focus(); });

  // Emoji / sticker picker
  $('emojiBtn').addEventListener('click', (e) => { e.stopPropagation(); openPicker('emoji'); });
  $('stickerBtn').addEventListener('click', (e) => { e.stopPropagation(); openPicker('sticker'); });
  $('picker').addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => { if (isPickerOpen()) closePicker(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (isLightboxOpen()) closeLightbox();
    else if (isPickerOpen()) closePicker();
  });

  // Images: file picker and drag-and-drop onto the chat
  $('attachBtn').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', (e) => { sendImages(e.target.files); e.target.value = ''; });
  const sec = $('chatSection');
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  sec.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; sec.classList.add('dragging'); });
  sec.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  sec.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; sec.classList.remove('dragging'); } });
  sec.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    sec.classList.remove('dragging');
    sendImages(e.dataTransfer.files);
  });
}
