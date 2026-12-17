import sharp from 'sharp';
import { AppError } from '../utils/AppError.js';
import { sha256Checksum } from '../utils/fileValidator.js';

// Only extract the first bounded JPEG from our own scanner layout. Never execute PDF content.
function firstImage(bytes: Buffer) {
  const header = bytes.subarray(0, 2048).toString('latin1');
  if (!header.startsWith('%PDF-1.4\n%ApnaVault-Scan\n')) return;
  const marker = /\/Filter \/DCTDecode \/Length (\d{1,8}) >>\nstream\n/.exec(header);
  if (!marker) throw new AppError('Invalid scanner PDF', 400);
  const start = marker.index + marker[0].length,
    end = start + Number(marker[1]);
  if (end > bytes.length || bytes.toString('ascii', end, end + 10) !== '\nendstream')
    throw new AppError('Incomplete scan', 400);
  return bytes.subarray(start, end);
}

// Compare adjacent samples in a 9 x 8 greyscale grid. Four orientations permit quarter turns.
function hash(pixels: Buffer) {
  let bits = 0n;
  for (let i = 0; i < 72; i++)
    if (i % 9 !== 8) bits = (bits << 1n) | BigInt(pixels[i] > pixels[i + 1] + 2);
  return bits.toString(16).padStart(16, '0');
}
export function bands(hashes: string[] = []) {
  return [
    ...new Set(
      hashes.flatMap((h) => Array.from({ length: 8 }, (_, i) => i + '-' + h.slice(i * 2, i * 2 + 2))),
    ),
  ];
}
export function distance(a: string[] = [], b: string[] = []) {
  let min = 65;
  for (const x of a)
    for (const y of b) {
      let d = BigInt('0x' + x) ^ BigInt('0x' + y),
        n = 0;
      while (d) {
        d &= d - 1n;
        n++;
      }
      min = Math.min(min, n);
    }
  return min;
}

let processing = 0;
export async function fingerprint(buffer: Buffer, mime: string) {
  const fileChecksum = sha256Checksum(buffer);
  const pdf = mime === 'application/pdf';
  const bytes = pdf ? firstImage(buffer) : buffer;
  const visual: string[] = [];
  if (bytes) {
    if (processing >= 6) throw new AppError('Image processing busy. Retry shortly.', 429);
    processing++;
    try {
      const source = sharp(bytes, { limitInputPixels: 32_000_000, failOn: 'warning' });
      const meta = await source.metadata();
      if (
        meta.format !== (mime === 'image/png' ? 'png' : 'jpeg') ||
        (meta.pages ?? 1) > 1 ||
        Math.max(meta.width, meta.height) > 12000
      )
        throw Error();
      const raster = await source
        .autoOrient()
        .flatten({ background: '#fff' })
        .greyscale()
        .resize(96, 96, { fit: 'fill' })
        .raw()
        .toBuffer();
      for (const angle of [0, 90, 180, 270]) {
        const grid = await sharp(raster, { raw: { width: 96, height: 96, channels: 1 } })
          .rotate(angle)
          .resize(9, 8, { fit: 'fill' })
          .greyscale()
          .raw()
          .toBuffer();
        const h = hash(grid);
        const count = h.replace(/./g, (x) => parseInt(x, 16).toString(2)).replace(/0/g, '').length;
        if (count >= 5 && count <= 59) visual.push(h);
      }
    } catch {
      throw new AppError('Invalid image or unsupported dimensions (32 MP maximum)', 400);
    } finally {
      processing--;
    }
  }
  return { fileChecksum, visual, bands: bands(visual), fingerprintedAt: new Date() };
}
