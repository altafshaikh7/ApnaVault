export type Point = { x: number; y: number };
export type Raster = { width: number; height: number; data: Uint8ClampedArray };
export const full: Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
export function valid(p: Point[]) {
  return (
    p.length === 4 &&
    p.every(
      (a, i) =>
        a.x >= 0 && a.y >= 0 && a.x <= 1 && a.y <= 1 && cross(a, p[(i + 1) % 4], p[(i + 2) % 4]) > 0.002,
    )
  );
}
function hull(points: Point[]) {
  const chain = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  const poly = chain(points).concat(chain(points.reverse()));
  // Simplify the convex envelope by removing the corner with least area loss.
  while (poly.length > 4) {
    let loss = Infinity,
      at = 0;
    poly.forEach((v, i) => {
      const area = cross(poly.at(i - 1)!, v, poly[(i + 1) % poly.length]);
      if (area < loss) {
        loss = area;
        at = i;
      }
    });
    poly.splice(at, 1);
  }
  const first = poly.reduce((best, v, i) => (v.x + v.y < poly[best].x + poly[best].y ? i : best), 0);
  return poly.slice(first).concat(poly.slice(0, first));
}
export function detect({ data, width: w, height: h }: Raster) {
  const n = w * h,
    grey = new Uint8Array(n),
    rim = [];
  let total = 0,
    lap = 0,
    bright = 0;
  for (let i = 0; i < n; i++) {
    const v = (grey[i] = Math.round((data[4 * i] * 3 + data[4 * i + 1] * 6 + data[4 * i + 2]) / 10));
    total += v;
    if (v > 250) bright++;
    if (i < w || i >= n - w || i % w === 0 || i % w === w - 1) rim.push(v);
  }
  rim.sort((a, b) => a - b);
  const bg = rim[Math.floor(rim.length / 2)];
  const mask = new Uint8Array(n);
  let contrast = 0;
  for (let i = w; i < n - w; i++) {
    const d = Math.abs(grey[i] - bg);
    contrast += d;
    lap += (grey[i] * 4 - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w]) ** 2;
  }
  const cutoff = Math.max(20, (contrast / n) * 0.75);
  for (let i = w; i < n - w; i++)
    if (i % w && i % w !== w - 1 && Math.abs(grey[i] - bg) > cutoff) mask[i] = 1;
  const queue = new Int32Array(n);
  let best = 0,
    corners: Point[] | undefined;
  for (let i = 0; i < n; i++)
    if (mask[i]) {
      let end = 1;
      queue[0] = i;
      mask[i] = 0;
      for (let k = 0; k < end; k++) {
        const j = queue[k];
        for (const l of [j - 1, j + 1, j - w, j + w])
          if (mask[l]) {
            mask[l] = 0;
            queue[end++] = l;
          }
      }
      if (end < 0.085 * n || end <= best) continue;
      const left = new Int32Array(h).fill(w),
        right = new Int32Array(h).fill(-1);
      for (let k = 0; k < end; k++) {
        const j = queue[k],
          y = Math.floor(j / w),
          x = j % w;
        left[y] = Math.min(left[y], x);
        right[y] = Math.max(right[y], x);
      }
      const points: Point[] = [];
      for (let y = 0; y < h; y++)
        if (right[y] >= 0)
          points.push(
            { x: left[y] / (w - 1), y: y / (h - 1) },
            { x: right[y] / (w - 1), y: y / (h - 1) },
          );
      const p = hull(points);
      if (!valid(p)) continue;
      const area = (cross(p[0], p[1], p[2]) + cross(p[0], p[2], p[3])) / 2;
      if (area > 0.96 || end / (n * area) < 0.5 || end / (n * area) > 1.16) continue;
      const cx = p.reduce((s, a) => s + a.x, 0) / 4,
        cy = p.reduce((s, a) => s + a.y, 0) / 4;
      corners = p.map(({ x, y }) => ({
        x: clamp(cx + (x - cx) * 1.025),
        y: clamp(cy + (y - cy) * 1.025),
      }));
      best = end;
    }
  const warnings: string[] = [];
  if (total / n < 65) warnings.push('Improve lighting');
  if (bright / n > 0.78) warnings.push('Check for overexposure');
  else if (bright / n > 0.18 && total / n < 170) warnings.push('Check for glare');
  if (lap / n < 65) warnings.push('Check focus and hold steady');
  if (!corners) warnings.push('No clear boundary. Align all four edges or crop manually');
  else if (best / n < 0.28) warnings.push('Move closer');
  return { corners, warnings };
}
export const clamp = (x: number) => Math.max(0, Math.min(1, x));

// Inverse homography maps the output unit rectangle to the selected quadrilateral.
export function warp(source: Raster, points: Point[], turns = 0, maxSide = 2600): Raster {
  if (!valid(points)) throw Error('Adjust the corners so the edges do not cross.');
  const { width: w, height: h, data } = source;
  const [a, b, c, d] = points
    .map((_, i) => points[(i + 4 - (turns % 4)) % 4])
    .map((p) => ({ x: p.x * (w - 1), y: p.y * (h - 1) }));
  const length = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
  const W = Math.max(length(a, b), length(c, d)),
    H = Math.max(length(a, d), length(b, c));
  const scale = Math.min(1, maxSide / Math.max(W, H)),
    width = Math.max(2, Math.round(W * scale)),
    height = Math.max(2, Math.round(H * scale));
  const dx = b.x - c.x,
    dy = b.y - c.y,
    ex = d.x - c.x,
    ey = d.y - c.y,
    sx = a.x - b.x + c.x - d.x,
    sy = a.y - b.y + c.y - d.y;
  const det = dx * ey - ex * dy;
  if (Math.abs(det) < 1e-6) throw Error('Crop too narrow.');
  const g = (sx * ey - ex * sy) / det,
    k = (dx * sy - sx * dy) / det;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1),
        v = y / (height - 1),
        den = 1 + g * u + k * v;
      const X = Math.min(
        w - 1,
        Math.max(0, (a.x * (1 - u - v) + b.x * (1 + g) * u + d.x * (1 + k) * v) / den),
      );
      const Y = Math.min(
        h - 1,
        Math.max(0, (a.y * (1 - u - v) + b.y * (1 + g) * u + d.y * (1 + k) * v) / den),
      );
      const ix = Math.min(w - 2, Math.floor(X)),
        iy = Math.min(h - 2, Math.floor(Y)),
        fx = X - ix,
        fy = Y - iy;
      const pos = (y * width + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const t = (iy * w + ix) * 4 + ch,
          l = t + w * 4;
        out[pos + ch] =
          (1 - fy) * (data[t] * (1 - fx) + data[t + 4] * fx) +
          fy * (data[l] * (1 - fx) + data[l + 4] * fx);
      }
      out[pos + 3] = 255;
    }
  return { width, height, data: out };
}
