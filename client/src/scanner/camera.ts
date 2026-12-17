export function stopStream(stream?: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}
export async function startCamera(front: boolean, signal: AbortSignal) {
  if (!globalThis.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    throw Error('Camera needs HTTPS or localhost. Import an image instead.');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: front ? 'user' : 'environment' },
        width: { ideal: 2560 },
        height: { ideal: 1920 },
      },
    });
    if (signal.aborted) {
      stopStream(stream);
      signal.throwIfAborted();
    }
    return stream;
  } catch (e) {
    if (signal.aborted) throw e;
    const name = (e as Error).name;
    throw Error(
      name === 'NotAllowedError'
        ? 'Allow camera access or import a photo.'
        : name === 'NotFoundError'
          ? 'No camera found. Import a photo.'
          : name === 'NotReadableError'
            ? 'Camera busy. Close other camera apps and retry.'
            : 'Camera could not start. Import a photo or retry.',
    );
  }
}
export function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Image processing unavailable on this device.');
  return ctx;
}
export function frame(source: HTMLVideoElement | ImageBitmap, max: number) {
  const w = 'videoWidth' in source ? source.videoWidth : source.width,
    h = 'videoHeight' in source ? source.videoHeight : source.height;
  if (!w || !h) throw Error('Wait for a clear frame.');
  const scale = Math.min(1, max / Math.max(w, h));
  const ctx = canvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.drawImage(source, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return ctx;
}
export function jpeg(c: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(Error('Image encoding failed.'))), 'image/jpeg', quality),
  );
}
