/** Voice messages with MediaRecorder (Opus in WebM on Chrome/Firefox, AAC in MP4 on Safari). */

export interface Recording { blob: Blob; dur: number; type: string }
export interface Recorder { stop(): Promise<Recording | null>; cancel(): void; startedAt: number }

const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];

export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

export async function startRecording(): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const startedAt = Date.now();
  rec.start(250);
  const release = () => stream.getTracks().forEach((t) => t.stop());
  return {
    startedAt,
    stop: () => new Promise((resolve) => {
      if (rec.state === 'inactive') return resolve(null);
      rec.onstop = () => {
        release();
        const t = rec.mimeType || type || 'audio/webm';
        const blob = new Blob(chunks, { type: t });
        resolve(blob.size ? { blob, dur: (Date.now() - startedAt) / 1000, type: t } : null);
      };
      rec.stop();
    }),
    cancel() { rec.onstop = null; if (rec.state !== 'inactive') rec.stop(); release(); },
  };
}
