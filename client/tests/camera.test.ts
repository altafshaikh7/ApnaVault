import { it, expect, vi, afterEach } from 'vitest';
import { startCamera, stopStream } from '../src/scanner/camera.js';
afterEach(() => vi.unstubAllGlobals());
it('stops tracks even if permission resolves after closing', async () => {
  const stop = vi.fn(),
    stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } });
  const ac = new AbortController(),
    pending = startCamera(false, ac.signal);
  ac.abort();
  await expect(pending).rejects.toThrow();
  stopStream(stream);
  expect(stop).toHaveBeenCalledTimes(2);
});
it('provides fallbacks on permission denial and insecure origins', async () => {
  vi.stubGlobal('isSecureContext', false);
  await expect(startCamera(false, new AbortController().signal)).rejects.toThrow('HTTPS');
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: async () => {
        throw new DOMException('blocked', 'NotAllowedError');
      },
    },
  });
  await expect(startCamera(false, new AbortController().signal)).rejects.toThrow('Allow camera');
});
