/**
 * Files and voice clips: encrypted in the browser with the room key, uploaded
 * over HTTP to the room (PUT /api/room/<topic>/file/<id>), fetched and
 * decrypted on demand. Decrypted copies are kept as object URLs for the session.
 */
import { reactive } from 'vue';
import { SERVER_URL } from '@/config';
import { openBytes, sealBytes } from '@/lib/room-crypto';

const urls = reactive(new Map<string, string>()); // id -> object URL
const loading = new Map<string, Promise<string | null>>();

const fileUrl = (topic: string, id: string, own?: string) => {
  const u = new URL(`/api/room/${topic}/file/${id}`, SERVER_URL || location.origin);
  if (own) u.searchParams.set('own', own);
  return u.href;
};

/** Encrypt and upload; reports progress 0..1. Rejects on failure. */
export async function uploadFile(
  topic: string, key: CryptoKey, id: string, data: Blob, own: string, onProgress?: (p: number) => void,
): Promise<void> {
  const body = await sealBytes(key, await data.arrayBuffer());
  await new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', fileUrl(topic, id, own));
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error('HTTP ' + x.status)));
    x.onerror = () => reject(new Error('network'));
    x.send(body);
  });
  urls.set(id, URL.createObjectURL(data)); // the sender already has it
}

/** Object URL of a decrypted file, or null when it is gone from the server. */
export function fileObjectUrl(topic: string, key: CryptoKey, id: string, type: string): Promise<string | null> {
  const have = urls.get(id);
  if (have) return Promise.resolve(have);
  let p = loading.get(id);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(fileUrl(topic, id));
        if (!res.ok) return null;
        const plain = await openBytes(key, new Uint8Array(await res.arrayBuffer()));
        const url = URL.createObjectURL(new Blob([plain], { type }));
        urls.set(id, url);
        return url;
      } catch (e) {
        console.warn('[file]', e);
        return null;
      } finally {
        loading.delete(id);
      }
    })();
    loading.set(id, p);
  }
  return p;
}

export const cachedFileUrl = (id: string) => urls.get(id);

export function saveAs(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
