type Sheet = { width: number; height: number; image: Blob };
// A narrow PDF 1.4 writer for re-encoded RGB JPEG pages. No user strings,
// attachments, EXIF, links or scripts are embedded in the PDF structure.
export function pdf(pages: Sheet[], paper: string) {
  if (!pages.length) throw Error('Add a page first.');
  const parts: BlobPart[] = [],
    offsets: number[] = [];
  let length = 0;
  function write(part: string | Blob) {
    parts.push(part);
    length += typeof part === 'string' ? part.length : part.size;
  }
  function object(content: string, stream?: Blob) {
    offsets.push(length);
    write(offsets.length + ' 0 obj\n' + content);
    if (stream) {
      write('\nstream\n');
      write(stream);
      write('\nendstream');
    }
    write('\nendobj\n');
  }
  write('%PDF-1.4\n%ApnaVault-Scan\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object(
    '<< /Type /Pages /Count ' +
      pages.length +
      ' /Kids [' +
      pages.map((_, i) => 5 + i * 3 + ' 0 R').join(' ') +
      '] >>',
  );
  pages.forEach(({ width, height, image }, i) => {
    if (image.type !== 'image/jpeg' || !width || !height) throw Error('Invalid scan format');
    object(
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.size} >>`,
      image,
    );
    let [w, h] = paper === 'Letter' ? [612, 792] : [595, 842];
    if (width > height) [w, h] = [h, w];
    const margin = paper === 'Original' ? 0 : 18;
    if (!margin) {
      w = width * 0.75;
      h = height * 0.75;
    }
    const ratio = Math.min((w - 2 * margin) / width, (h - 2 * margin) / height),
      x = width * ratio,
      y = height * ratio;
    const draw = `q ${x.toFixed(3)} 0 0 ${y.toFixed(3)} ${((w - x) / 2).toFixed(3)} ${((h - y) / 2).toFixed(3)} cm /Scan Do Q`;
    object('<< /Length ' + draw.length + ' >>', new Blob([draw]));
    object(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Scan ${3 + 3 * i} 0 R >> >> /Contents ${4 + 3 * i} 0 R >>`,
    );
  });
  const start = length;
  write('xref\n0 ' + (offsets.length + 1) + '\n0000000000 65535 f \n');
  offsets.forEach((n) => write(String(n).padStart(10, '0') + ' 00000 n \n'));
  write(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
export function reorder<T>(items: T[], from: number, to: number) {
  const next = items.slice();
  if (from >= 0 && to >= 0 && from < items.length && to < items.length)
    next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
