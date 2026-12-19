/** Unread count in the tab title and favicon, plus the menu dot for other rooms. */
import { state } from '../state.js';
import { $ } from '../utils/dom.js';
import { loadUnread } from '../core/storage.js';

let lastBadge = null;

export const isViewing = () => !document.hidden && document.hasFocus();
const otherUnread = () =>
  Object.entries(loadUnread()).filter(([r]) => r !== state.current?.r).reduce((s, [, n]) => s + n, 0);

export function updateTitle() {
  const base = (state.current ? state.current.name + ' – ' : '') + 'Chat nhanh';
  const others = otherUnread(), total = state.unread + others;
  document.title = total ? '(' + (total > 99 ? '99+' : total) + ') ' + base : base;
  drawFavicon(total);
  $('menuBtn').classList.toggle('has-unread', others > 0);
  $('menuBtn').title = others ? 'Menu • ' + others + ' tin mới ở phòng khác' : 'Menu';
}

function drawFavicon(n) {
  if (n === lastBadge) return;
  lastBadge = n;
  try { paintFavicon(n); } catch (e) { console.warn('favicon', e); } // cosmetic: never break the app
}

function paintFavicon(n) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  // Blue chat bubble (manual rounded rect: roundRect is missing on older Safari).
  g.fillStyle = '#0b57d0';
  g.beginPath();
  g.moveTo(16, 6); g.arcTo(56, 6, 56, 46, 12); g.arcTo(56, 46, 4, 46, 12); g.arcTo(4, 46, 4, 6, 12); g.arcTo(4, 6, 56, 6, 12);
  g.closePath(); g.fill();
  g.beginPath(); g.moveTo(14, 42); g.lineTo(10, 58); g.lineTo(28, 44); g.fill();
  g.fillStyle = '#fff';
  for (const x of [18, 30, 42]) { g.beginPath(); g.arc(x, 26, 4, 0, 7); g.fill(); }
  if (n > 0) {
    // Red badge with the count in the top-right corner.
    g.fillStyle = '#d93025'; g.strokeStyle = '#fff'; g.lineWidth = 4;
    g.beginPath(); g.arc(46, 18, 17, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.font = 'bold 24px Roboto, Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(n > 9 ? '9+' : String(n), 46, 19);
  }
  $('favicon').href = c.toDataURL('image/png');
}

function clearUnread() {
  if (isViewing() && state.unread) { state.unread = 0; updateTitle(); }
}

export function bindBadge() {
  document.addEventListener('visibilitychange', clearUnread);
  window.addEventListener('focus', clearUnread);
  drawFavicon(0);
}
