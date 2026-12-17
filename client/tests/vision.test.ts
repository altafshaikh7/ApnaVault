import { expect, it } from 'vitest';
import { valid, full, detect, warp } from '../src/scanner/vision.js';
function fixture(dim = 230, soft = false) {
  const width = 200,
    height = 160,
    data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const edge = Math.min(
        x - 18 - y * 0.16,
        179 - x - y * 0.03,
        y - 14 - x * 0.08,
        144 - y - x * 0.02,
      );
      const v = soft ? Math.min(1, Math.max(0, (edge + 5) / 10)) : Number(edge >= 0);
      data.set([v * dim, v * dim, v * dim, 255], (y * width + x) * 4);
    }
  return { width, height, data };
}
it('detects tilted edges and corrects a trapezoid', () => {
  const source = fixture(),
    p = detect(source).corners!;
  expect(valid(p)).toBe(true);
  expect(p[0].x).toBeCloseTo(0.1, 1);
  expect(p[3].x).toBeCloseTo(0.2, 1);
  const r = warp(source, p);
  expect(r.width).toBeGreaterThan(r.height);
  for (const x of [0.06, 0.5, 0.94])
    for (const y of [0.06, 0.5, 0.94])
      expect(r.data[(Math.floor(r.height * y) * r.width + Math.floor(r.width * x)) * 4]).toBeGreaterThan(
        200,
      );
  expect(warp(source, p, 1).height).toBe(r.width);
});
it('warns on dim, blank or blurred frames', () => {
  expect(detect(fixture(60)).warnings).toContain('Improve lighting');
  expect(detect(fixture(0)).corners).toBeUndefined();
  expect(detect(fixture(150, true)).warnings.join()).toContain('focus');
});
it('rejects crossed and out-of-bounds corners', () => {
  expect(() => warp(fixture(), [full[0], full[2], full[1], full[3]])).toThrow();
  expect(valid([{ x: -1, y: 0 }, ...full.slice(1)])).toBe(false);
});
