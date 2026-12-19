import { el } from '../utils/dom.js';

// Render text with clickable links, using text nodes only (no innerHTML).
const URL_RE = /\b((?:https?:\/\/|www\.)[^\s<>"']+)/gi;

export function renderText(container, text, query) {
  let last = 0;
  const parts = [];
  for (const m of text.matchAll(URL_RE)) {
    let url = m[0];
    const trail = url.match(/[.,!?;:)\]]+$/);
    if (trail) url = url.slice(0, -trail[0].length);
    if (m.index > last) parts.push({ t: text.slice(last, m.index) });
    parts.push({ t: url, link: true });
    last = m.index + url.length;
  }
  if (last < text.length) parts.push({ t: text.slice(last) });
  for (const p of parts) {
    let node;
    if (p.link) {
      node = el('a');
      const href = /^https?:\/\//i.test(p.t) ? p.t : 'https://' + p.t;
      try { const u = new URL(href); if (u.protocol === 'http:' || u.protocol === 'https:') node.href = u.href; } catch {}
      node.target = '_blank';
      node.rel = 'noopener noreferrer';
    } else node = document.createDocumentFragment();
    appendHighlighted(node, p.t, query);
    container.appendChild(node);
  }
}

/** Append text, wrapping matches of the search query in <mark>. */
function appendHighlighted(parent, s, q) {
  if (!q) { parent.appendChild(document.createTextNode(s)); return; }
  const lower = s.toLocaleLowerCase('vi'), ql = q.toLocaleLowerCase('vi');
  let i = 0, j;
  while ((j = lower.indexOf(ql, i)) !== -1) {
    if (j > i) parent.appendChild(document.createTextNode(s.slice(i, j)));
    parent.appendChild(el('mark', null, s.slice(j, j + q.length)));
    i = j + q.length;
  }
  if (i < s.length) parent.appendChild(document.createTextNode(s.slice(i)));
}
