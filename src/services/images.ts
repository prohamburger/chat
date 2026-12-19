/**
 * Images: compressed to a small JPEG in the browser, stored on the server as an
 * encrypted blob (over the room socket) and referenced by id from the message.
 * Decoded images are cached in memory (reactive, so the UI updates when one
 * arrives) and in sessionStorage.
 */
import { reactive } from 'vue';
import { IMG_MAX_B64 } from '@/config';

const cache = reactive(new Map<string, string>()); // id -> data URL
const storeKey = (id: string) => 'cn_img_' + id;

export function imgGet(id: string): string | undefined {
  if (!cache.has(id)) {
    try { const v = sessionStorage.getItem(storeKey(id)); if (v) cache.set(id, v); } catch {}
  }
  return cache.get(id);
}

export function imgPut(id: string, url: string | null) {
  if (typeof url !== 'string' || !url.startsWith('data:image/') || url.length > IMG_MAX_B64 * 1.5) return;
  cache.set(id, url);
  try { sessionStorage.setItem(storeKey(id), url); } catch { /* storage full: keep in memory only */ }
}

export async function compressImage(file: Blob): Promise<{ url: string; w: number; h: number } | null> {
  let src: ImageBitmap | HTMLImageElement;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    src = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = URL.createObjectURL(file);
    });
  }
  const W = src.width, H = src.height;
  let out: { url: string; w: number; h: number } | null = null;
  for (const [max, q] of [[1280, 0.72], [1024, 0.66], [800, 0.6], [640, 0.55], [480, 0.5], [360, 0.45]]) {
    const s = Math.min(1, max / Math.max(W, H));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(W * s));
    c.height = Math.max(1, Math.round(H * s));
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, 0, 0, c.width, c.height);
    out = { url: c.toDataURL('image/jpeg', q), w: c.width, h: c.height };
    if (out.url.length <= IMG_MAX_B64) break;
  }
  if ('close' in src) src.close();
  return out;
}
