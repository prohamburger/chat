import './styles/base.css';
import './styles/layout.css';
import './styles/messages.css';
import './styles/composer.css';
import './styles/overlays.css';
import './styles/responsive.css';

import { state } from './state.js';
import { initIdentity, me } from './core/identity.js';
import { parseHash } from './core/rooms.js';
import { STORAGE_KEYS } from './core/storage.js';
import { enterRoom, sayBye } from './net/session.js';
import { bindAppActions, changeName, newRoom } from './app.js';
import { bindBadge, updateTitle } from './ui/badge.js';
import { bindComposer } from './ui/composer.js';
import { renderHeader } from './ui/header.js';
import { bindLayout } from './ui/layout.js';
import { bindLightbox } from './ui/lightbox.js';
import { renderMessages } from './ui/messages.js';
import { renderRooms } from './ui/rooms-list.js';
import { bindSearch } from './ui/search.js';

window.__chatLoaded = true; // read by public/boot-watchdog.js

initIdentity();
bindBadge();
bindLayout();
bindLightbox();
bindSearch();
bindComposer();
bindAppActions();

window.addEventListener('pagehide', sayBye);
// Another tab changed the saved rooms or unread counts.
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEYS.unread || e.key === STORAGE_KEYS.rooms) { renderRooms(); updateTitle(); }
});
window.addEventListener('hashchange', () => {
  const h = parseHash();
  if (h && h.r !== state.current?.r) enterRoom(h.r, h.k, h.n);
});
// Refresh day labels ("Hôm nay" → "Hôm qua").
setInterval(() => renderMessages(false, true), 10 * 60 * 1000);

(async function start() {
  window.__chatStarted = true;
  renderHeader();
  if (!me.name) await changeName(true);
  const h = parseHash();
  if (h) enterRoom(h.r, h.k, h.n);
  else newRoom(false);
})();
