/** Short two-tone "ding" for new messages (Web Audio, no sound file). */
let ctx: AudioContext | null = null;
let last = 0;

// Browsers only allow sound after the user has interacted with the page.
const unlock = () => { ctx ||= new AudioContext(); if (ctx.state === 'suspended') ctx.resume().catch(() => {}); };
addEventListener('pointerdown', unlock, { once: true, capture: true });
addEventListener('keydown', unlock, { once: true, capture: true });

export const soundOn = () => localStorage.getItem('cn_sound') !== '0';
export const setSoundOn = (on: boolean) => localStorage.setItem('cn_sound', on ? '1' : '0');

export function ding() {
  const now = Date.now();
  if (!soundOn() || !ctx || ctx.state !== 'running' || now - last < 1500) return;
  last = now;
  const t = ctx.currentTime;
  for (const [i, f] of [880, 1320].entries()) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    const s = t + i * 0.12;
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.25, s + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.25);
    o.connect(g).connect(ctx.destination);
    o.start(s);
    o.stop(s + 0.3);
  }
}
