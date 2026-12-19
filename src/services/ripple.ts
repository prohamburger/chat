/**
 * Material ripple: pressing a button spreads a circle from the press point,
 * as in Gmail and Google Chat. One listener for the whole page.
 */
const TARGETS = [
  '.btn', '.icon-btn', '.link-btn', '.round-add', '.rail-btn', '.tool', '.send', '.leave', '.invite-row', '.me',
  '.room', '.theme-switch button', '.col-tabs button', '.picker-tabs button', '.chips button', '.react',
  '.people li.friend', '.people.pick li', '.login-btn', '.file-card',
].join(',');

export function installRipple(root: Document = document) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const el = (e.target as Element | null)?.closest<HTMLElement>(TARGETS);
    if (!el || (el as HTMLButtonElement).disabled) return;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    let host = el.querySelector<HTMLElement>(':scope > .ripple-host');
    if (!host) {
      host = document.createElement('span');
      host.className = 'ripple-host';
      el.prepend(host);
    }
    const r = el.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    // Big enough to reach the farthest corner.
    const size = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
    const dot = document.createElement('span');
    dot.className = 'ripple';
    dot.style.cssText = `width:${size}px;height:${size}px;left:${x - size / 2}px;top:${y - size / 2}px`;
    host.appendChild(dot);
    const born = performance.now();
    const release = () => {
      removeEventListener('pointerup', release);
      removeEventListener('pointercancel', release);
      // Let it grow a little before fading, even on a quick tap.
      setTimeout(() => { dot.classList.add('out'); setTimeout(() => dot.remove(), 320); }, Math.max(0, 180 - (performance.now() - born)));
    };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
  }, { passive: true });
}
