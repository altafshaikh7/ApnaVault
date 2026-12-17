import { it, expect, vi } from 'vitest';
import { inspectImage } from '../src/services/imageBounds.js';
import { readImage } from '../src/scanner/process.js';
function png(w: number, h: number) {
  const header = new DataView(new ArrayBuffer(24));
  [0x89504e47, 0x0d0a1a0a, 13, 0x49484452, w, h].forEach((v, i) => header.setUint32(4 * i, v));
  return new Blob([header.buffer], { type: 'image/png' });
}
it('rejects oversized, truncated and malformed images before decoding', async () => {
  const decode = vi.fn();
  vi.stubGlobal('createImageBitmap', decode);
  try {
    for (const blob of [
      png(8192, 8192),
      png(13000, 40),
      png(0, 500),
      new Blob(['bad'], { type: 'image/jpeg' }),
      new Blob([new Uint8Array(50)], { type: 'image/png' }),
    ])
      await expect(readImage(blob, 420)).rejects.toThrow();
    expect(decode).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
it('allows bounded PNG and JPEG headers and closes bitmaps on render errors', async () => {
  await inspectImage(png(512, 512));
  const data = new Uint8Array(30);
  data.set([255, 216, 255, 224, 0, 4, 0, 0, 255, 194, 0, 11, 8, 2, 0, 3, 0]);
  await inspectImage(new Blob([data], { type: 'image/jpeg' }));
  const close = vi.fn();
  vi.stubGlobal('createImageBitmap', async () => ({ width: 13000, height: 512, close }));
  try {
    await expect(readImage(png(100, 100), 420)).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
