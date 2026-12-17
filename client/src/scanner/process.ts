import { inspectImage, checkDimensions } from '../services/imageBounds.js';
import { canvas, frame, jpeg } from './camera.js';
import { detect, type Raster } from './vision.js';
import { render, type Settings } from './render.js';

export type Page = { original: Blob; settings: Settings; image: Blob; width: number; height: number };
export async function readImage(file: Blob, max: number) {
  if (file.size > 16 * 1048576 || !['image/png', 'image/jpeg'].includes(file.type))
    throw Error('Use JPEG or PNG up to 16 MiB.');
  await inspectImage(file, 16);
  const source = await createImageBitmap(file);
  try {
    checkDimensions(source.width, source.height, 16);
    const ctx = frame(source, max);
    return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  } finally {
    source.close();
  }
}
export const analyze = async (file: Blob) => detect(await readImage(file, 420));
async function compute(source: ImageData, settings: Settings, max: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if (typeof Worker === 'undefined') return render(source, settings, max);
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Raster>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      worker.onerror = () => reject(Error('Image processing unavailable.'));
      worker.onmessage = (e) => (e.data ? resolve(e.data) : reject(Error('Check crop and retry.')));
      worker.postMessage({ source, settings, max }, [source.data.buffer]);
    });
  } finally {
    worker.terminate();
  }
}
export async function processPage(
  original: Blob,
  settings: Settings,
  signal: AbortSignal,
  preview = false,
  quality = 0.92,
): Promise<Page> {
  const max = preview ? 600 : 2600;
  const image = await compute(await readImage(original, max), settings, max, signal);
  const { width, height } = image,
    ctx = canvas(width, height);
  ctx.putImageData(new ImageData(new Uint8ClampedArray(image.data), width, height), 0, 0);
  const blob = await jpeg(ctx.canvas, quality);
  return { original, settings, image: blob, width, height };
}
