import { it, expect } from 'vitest';
import sharp from 'sharp';
import { pdf, reorder } from '../src/scanner/pdf.js';
import { fingerprint } from '../../server/src/services/fingerprint.js';
it('writes real JPEG pages with correct xref offsets, order and orientation', async () => {
  const pages = await Promise.all(
    [false, true].map(async (flip) => {
      const width = flip ? 300 : 200,
        height = flip ? 200 : 300;
      const bytes = await sharp({ create: { width, height, channels: 3, background: 'white' } })
        .jpeg()
        .toBuffer();
      return { width, height, image: new Blob([bytes], { type: 'image/jpeg' }) };
    }),
  );
  for (const paper of ['Letter', 'A4', 'Original']) {
    const file = pdf(reorder(pages, 1, 0), paper);
    const bytes = Buffer.from(await file.arrayBuffer()),
      s = bytes.toString('latin1');
    expect(s).toContain('/Count 2');
    expect(s.indexOf('/Width 300')).toBeLessThan(s.indexOf('/Width 200'));
    const offset = Number(s.match(/startxref\n(\d+)/)?.[1]);
    expect(s.slice(offset, offset + 4)).toBe('xref');
    const refs = Array.from(s.matchAll(/(\d{10}) 00000 n /g));
    expect(refs).toHaveLength(8);
    refs.forEach((m, i) => expect(s.slice(Number(m[1]))).toMatch(new RegExp('^' + (i + 1) + ' 0 obj')));
    await expect(fingerprint(bytes, 'application/pdf')).resolves.toHaveProperty('fileChecksum');
  }
  expect(() => pdf([], 'Letter')).toThrow();
});
