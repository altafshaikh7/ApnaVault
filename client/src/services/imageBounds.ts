// Inspect the header before allocating a decoded raster or setting an image URL.
export function checkDimensions(width: number, height: number, min = 1) {
  if (width * height > 32_000_000 || Math.max(width, height) > 12_000 || Math.min(width, height) < min)
    throw Error('Image dimensions outside the allowed range (up to 32 MP, 12,000 pixels per side).');
}
export async function inspectImage(file: Blob, min = 1) {
  const view = new DataView(await file.slice(0, 512 * 1024).arrayBuffer());
  const invalid = () => Error('Invalid or unsupported image header. Choose a JPEG or PNG.');
  const n = view.byteLength;
  if (n < 24) throw invalid();
  if (file.type === 'image/png') {
    if (
      view.getUint32(0) !== 0x89504e47 ||
      view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 ||
      view.getUint32(12) !== 0x49484452
    )
      throw invalid();
    return checkDimensions(view.getUint32(16), view.getUint32(20), min);
  }
  if (file.type !== 'image/jpeg' || view.getUint16(0) !== 0xffd8) throw invalid();
  let i = 2;
  while (i + 9 <= n) {
    if (view.getUint8(i++) !== 255) break;
    while (i < n && view.getUint8(i) === 255) i++;
    if (i + 8 > n) break;
    const tag = view.getUint8(i++),
      len = view.getUint16(i);
    if (len < 2 || i + len > n || tag === 0xda || tag === 0xd9) break;
    if ([0xc0, 0xc1, 0xc2].includes(tag) && len >= 8)
      return checkDimensions(view.getUint16(i + 5), view.getUint16(i + 3), min);
    i += len;
  }
  throw invalid();
}
