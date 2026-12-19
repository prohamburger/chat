/**
 * Images: compressed to a small JPEG in the browser. Direct links get the
 * whole data URL in one message; the relays get it in small chunks. Anyone who
 * has an image answers "imgreq" from people who don't (late joiners, missed chunks).
 */
import { IMG_MAX_B64, IMG_MAX_FILE } from '../config.js';
import { state } from '../state.js';
import { clean, randId } from '../utils/text.js';
import { el, toast } from '../utils/dom.js';
import { postMessage } from '../ui/composer.js';

const cache = new Map(); // id -> data URL
const parts = new Map(); // id -> { parts, got, n, at }
const asked = new Map(); // id -> last request time
let net = null; // set by the open room: { push(id, pid?), ask(id) }

const storeKey = (id) => 'cn_img_' + id;

export function setImgNet(n) { net = n; }

export function imgGet(id) {
  if (!cache.has(id)) {
    try { const v = sessionStorage.getItem(storeKey(id)); if (v) cache.set(id, v); } catch {}
  }
  return cache.get(id);
}

export function imgPut(id, url) {
  if (typeof url !== 'string' || !url.startsWith('data:image/') || url.length > IMG_MAX_B64 * 1.5) return;
  cache.set(id, url);
  parts.delete(id);
  try { sessionStorage.setItem(storeKey(id), url); } catch { /* storage full: keep in memory only */ }
  for (const box of photoBoxes(id)) fillPhoto(box, url);
}

const photoBoxes = (id) => [...document.querySelectorAll('.photo')].filter((b) => b.dataset.img === id);

export function fillPhoto(box, url) {
  box.querySelector('.loading')?.remove();
  let im = box.querySelector('img');
  if (!im) { im = el('img'); im.alt = 'Ảnh'; box.appendChild(im); }
  im.src = url;
}

function showProgress(id) {
  const p = parts.get(id);
  if (!p) return;
  for (const box of photoBoxes(id)) {
    const l = box.querySelector('.loading');
    if (l) l.textContent = 'Đang tải ảnh… ' + Math.round((100 * p.got) / p.n) + '%';
  }
}

/** A relay chunk {i, n, k, d} of an image. */
export function onImgChunk(d) {
  const id = clean(d?.i, 40), n = Number(d?.n), k = Number(d?.k);
  if (!id || !(n > 0 && n <= 200) || !(k >= 0 && k < n) || typeof d.d !== 'string') return;
  if (imgGet(id)) return;
  let p = parts.get(id);
  if (!p || p.n !== n) { p = { parts: new Array(n), got: 0, n }; parts.set(id, p); }
  p.at = Date.now();
  if (p.parts[k] == null) { p.parts[k] = d.d; p.got++; }
  if (p.got === n) imgPut(id, p.parts.join('')); else showProgress(id);
}

/** Ask the room for an image we don't have (rate-limited). */
export function ensureImage(id, force = false) {
  if (imgGet(id) || !net) return;
  if (force) asked.delete(id);
  const p = parts.get(id);
  if (p && Date.now() - p.at < 8000) return; // still arriving
  if (Date.now() - (asked.get(id) || 0) < 15000) return;
  asked.set(id, Date.now());
  net.ask(id);
}

async function compressImage(file) {
  let src;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    src = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = URL.createObjectURL(file);
    });
  }
  const W = src.width, H = src.height;
  let out = null;
  for (const [max, q] of [[1280, 0.72], [1024, 0.66], [800, 0.6], [640, 0.55], [480, 0.5], [360, 0.45]]) {
    const s = Math.min(1, max / Math.max(W, H));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(W * s));
    c.height = Math.max(1, Math.round(H * s));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, 0, 0, c.width, c.height);
    out = { url: c.toDataURL('image/jpeg', q), w: c.width, h: c.height };
    if (out.url.length <= IMG_MAX_B64) break;
  }
  src.close?.();
  return out;
}

export async function sendImages(files) {
  const imgs = [...files].filter((f) => f?.type?.startsWith('image/')).slice(0, 10);
  if (!imgs.length || !state.current) return;
  for (const f of imgs) {
    if (f.size > IMG_MAX_FILE) { toast('Ảnh quá lớn (tối đa 40MB)'); continue; }
    let r;
    try { r = await compressImage(f); } catch (e) { console.warn(e); toast('Không đọc được ảnh này'); continue; }
    if (!r || r.url.length > IMG_MAX_B64) { toast('Ảnh quá lớn, không nén được'); continue; }
    const id = randId(14);
    imgPut(id, r.url);
    postMessage({ img: { i: id, w: r.w, h: r.h } });
    net?.push(id);
  }
}
