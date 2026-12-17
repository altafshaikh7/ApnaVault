import { expect, it, vi } from 'vitest';
import { suggest } from '../src/scanner/ocr.js';

it('releases the bitmap and falls back to manual entry if the device reader fails', async () => {
  const close = vi.fn();
  vi.resetModules();
  vi.stubGlobal('createImageBitmap', async () => ({ close }));
  vi.stubGlobal(
    'TextDetector',
    class {
      async detect() {
        throw Error('device error');
      }
    },
  );
  try {
    const { suggestions } = await import('../src/scanner/ocr.js');
    await expect(suggestions(new Blob())).rejects.toThrow('Enter details manually');
    expect(close).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});
it('suggests only allowed labels and valid, explicitly marked dates', () => {
  expect(
    suggest('Passport ABC1234567 DOB 15/10/1995 Date of issue: 12/12/2020 Date of expiry 01-03-2030'),
  ).toEqual({
    title: 'Passport',
    category: 'identity',
    issueDate: '2020-12-12',
    expiryDate: '2030-03-01',
  });
  expect(suggest('insurance passport expiry date 31/02/2028')).toEqual({});
  expect(suggest('गुणपत्रिका').category).toBe('education');
});
