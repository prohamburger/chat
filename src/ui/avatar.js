import { el } from '../utils/dom.js';
import { colorFor } from '../utils/text.js';

export function avatar(name, size = 32) {
  const a = el('span', 'avatar s' + size, Array.from((name || '?').trim())[0] || '?');
  a.style.background = colorFor(name || '?');
  a.title = name || '';
  return a;
}
