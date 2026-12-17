import { warp, type Point, type Raster } from './vision.js';
export const presets = [
  'Original',
  'Auto enhance',
  'Grayscale',
  'Black and white',
  'Color document',
  'High contrast',
];
export const initial = { brightness: 0, contrast: 0, sharpness: 0, turns: 0, preset: 'Original' };
export type Settings = typeof initial & { points: Point[] };
export function render(source: Raster, settings: Settings, max: number) {
  const image = warp(source, settings.points, settings.turns, max);
  const { data, width, height } = image,
    { brightness, contrast, sharpness, preset } = settings;
  const grey = preset === 'Grayscale' || preset === 'Black and white';
  const gain =
    (1 + contrast / 100) * (preset === 'High contrast' ? 1.8 : preset === 'Color document' ? 1.12 : 1);
  const original = sharpness ? data.slice() : data;
  let low = 0,
    high = 255;
  if (preset === 'Auto enhance') {
    const hist = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4)
      hist[Math.round((data[i] + data[i + 1] + data[i + 2]) / 3)]++;
    let l = 0,
      h = 0;
    while (low < 100 && (l += hist[low]) < width * height * 0.01) low++;
    while (high > 155 && (h += hist[high]) < width * height * 0.01) high--;
  }
  const stride = width * 4;
  for (let i = 0; i < data.length; i += 4) {
    for (let c = i; c < i + 3; c++) {
      let v = original[c];
      if (
        sharpness &&
        i >= stride &&
        i < data.length - stride &&
        i % stride > 0 &&
        i % stride < stride - 4
      )
        v +=
          ((v - (original[c - stride] + original[c + stride] + original[c - 4] + original[c + 4]) / 4) *
            sharpness) /
          50;
      data[c] = (((v - low) * 255) / (high - low) - 128) * gain + 128 + brightness;
    }
    if (grey) {
      const v = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      data[i] = data[i + 1] = data[i + 2] = preset === 'Grayscale' ? v : v > 145 ? 255 : 0;
    }
  }
  return image;
}
