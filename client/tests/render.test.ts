import { it, expect } from 'vitest';
import { render, initial, presets } from '../src/scanner/render.js';
import { full } from '../src/scanner/vision.js';
it('applies grayscale and threshold filters without changing the original', () => {
  const data = new Uint8ClampedArray(Array(100).fill([30, 72, 250, 255]).flat());
  for (const preset of presets) {
    const r = render({ width: 10, height: 10, data }, { ...initial, points: full, preset }, 600);
    if (preset === 'Grayscale') expect(r.data[0]).toBe(r.data[2]);
    if (preset === 'Black and white') expect(r.data[0]).toBe(0);
    if (preset === 'Original') expect(r.data[2]).toBe(250);
  }
  expect(data[0]).toBe(30);
});
