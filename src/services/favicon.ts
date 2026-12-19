/** Draw the tab icon with an unread count badge. */
let last: number | null = null;

export function setFaviconBadge(n: number) {
  if (n === last) return;
  last = n;
  try { paint(n); } catch (e) { console.warn('favicon', e); } // cosmetic: never break the app
}

function paint(n: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  // Blue chat bubble (manual rounded rect: roundRect is missing on older Safari).
  g.fillStyle = '#3d8bfd';
  g.beginPath();
  g.moveTo(16, 6); g.arcTo(56, 6, 56, 46, 12); g.arcTo(56, 46, 4, 46, 12); g.arcTo(4, 46, 4, 6, 12); g.arcTo(4, 6, 56, 6, 12);
  g.closePath(); g.fill();
  g.beginPath(); g.moveTo(14, 42); g.lineTo(10, 58); g.lineTo(28, 44); g.fill();
  g.fillStyle = '#fff';
  for (const x of [18, 30, 42]) { g.beginPath(); g.arc(x, 26, 4, 0, 7); g.fill(); }
  if (n > 0) {
    g.fillStyle = '#ef4444'; g.strokeStyle = '#fff'; g.lineWidth = 4;
    g.beginPath(); g.arc(46, 18, 17, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.font = 'bold 24px Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(n > 9 ? '9+' : String(n), 46, 19);
  }
  let link = document.querySelector<HTMLLinkElement>('link#favicon');
  if (!link) { link = document.createElement('link'); link.id = 'favicon'; link.rel = 'icon'; document.head.appendChild(link); }
  link.href = c.toDataURL('image/png');
}
