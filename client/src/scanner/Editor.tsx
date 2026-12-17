import { useEffect, useState } from 'react';
import { button, control, row, subtle } from '../pages/vaultUI.js';
import { analyze, processPage, type Page } from './process.js';
import { clamp, full, valid, type Point } from './vision.js';
import { initial, presets } from './render.js';

export function Photo({ blob, alt, style }: { blob: Blob; alt: string; style: string }) {
  return (
    <img
      alt={alt}
      className={style}
      draggable={false}
      ref={(el) => {
        if (!el) return;
        const url = URL.createObjectURL(blob);
        el.src = url;
        return () => URL.revokeObjectURL(url);
      }}
    />
  );
}
export function Editor({
  original,
  previous,
  save,
  cancel,
}: {
  original: Blob;
  previous?: Page;
  save: (page: Page) => void;
  cancel: () => void;
}) {
  const [s, update] = useState(previous?.settings ?? { ...initial, points: full }),
    [zoom, scale] = useState(1),
    [preview, show] = useState<Blob>(),
    [error, fail] = useState(''),
    [notice, hint] = useState(''),
    [busy, setBusy] = useState(false);
  const [revision, detectAgain] = useState(0);
  useEffect(() => {
    let live = true;
    analyze(original)
      .then(({ corners, warnings }) => {
        if (!live) return;
        hint([...(corners ? ['Document detected. Check all edges.'] : []), ...warnings].join(' · '));
        if (revision || !previous) update((v) => ({ ...v, points: corners ?? full }));
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [original, previous, revision]);
  useEffect(() => {
    const ac = new AbortController();
    const timer = setTimeout(
      () => {
        processPage(original, s, ac.signal, !busy)
          .then((page) => {
            if (ac.signal.aborted) return;
            if (busy) save(page);
            else show(page.image);
          })
          .catch((e) => {
            if (!ac.signal.aborted) {
              fail(e.message);
              setBusy(false);
            }
          });
      },
      busy ? 0 : 160,
    );
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [s, original, busy, save]);
  function move(index: number, point: Point) {
    const points = s.points.map((v, i) => (index === i ? { x: clamp(point.x), y: clamp(point.y) } : v));
    if (valid(points)) update({ ...s, points });
  }
  return (
    <div className="space-y-4">
      <p role="status">{notice}</p>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <fieldset disabled={busy} className="space-y-3 min-w-0">
        <div className="overflow-auto max-h-[45vh] bg-slate-100 rounded-lg p-5">
          <div className="relative mx-auto" style={{ width: zoom * 100 + '%' }}>
            <Photo blob={original} alt="Original scan" style="w-full" />
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
            >
              <polygon
                points={s.points.map((p) => p.x + ',' + p.y).join(' ')}
                fill="#10b98122"
                stroke="#059669"
                strokeWidth=".006"
              />
            </svg>
            {s.points.map((p, i) => (
              <button
                key={i}
                aria-label={'Corner ' + (i + 1) + ', use arrow keys'}
                style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}
                className="absolute -translate-x-1/2 -translate-y-1/2 touch-none size-8 rounded-full border-2 border-white bg-emerald-700 text-white shadow"
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const box = e.currentTarget.parentElement!.getBoundingClientRect();
                  move(i, {
                    x: (e.clientX - box.left) / box.width,
                    y: (e.clientY - box.top) / box.height,
                  });
                }}
                onKeyDown={(e) => {
                  if (!e.key.startsWith('Arrow')) return;
                  e.preventDefault();
                  move(i, {
                    x: p.x + (e.key === 'ArrowRight' ? 0.005 : e.key === 'ArrowLeft' ? -0.005 : 0),
                    y: p.y + (e.key === 'ArrowDown' ? 0.005 : e.key === 'ArrowUp' ? -0.005 : 0),
                  });
                }}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>
        <div className={row}>
          <label>
            Zoom{' '}
            <input
              type="range"
              min="1"
              max="3"
              step=".1"
              value={zoom}
              onChange={(e) => scale(+e.target.value)}
            />
          </label>
          <button className={subtle} onClick={() => detectAgain(revision + 1)}>
            Detect again
          </button>
          <button className={subtle} onClick={() => update({ ...s, points: full })}>
            Reset crop
          </button>
        </div>
        {preview && <Photo blob={preview} alt="Corrected preview" style="mx-auto max-w-full max-h-56" />}
        <div className={row}>
          <select
            aria-label="Enhancement"
            className={control}
            value={s.preset}
            onChange={(e) => update({ ...s, preset: e.target.value })}
          >
            {presets.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          {[-1, 1].map((n) => (
            <button
              key={n}
              className={subtle}
              onClick={() => update({ ...s, turns: (s.turns + 4 + n) % 4 })}
            >
              Rotate {n === 1 ? 'right' : 'left'}
            </button>
          ))}
        </div>
        {(['brightness', 'contrast', 'sharpness'] as const).map((k) => (
          <label className="flex gap-3 justify-between capitalize" key={k}>
            {k}
            <input
              type="range"
              min={k === 'sharpness' ? 0 : -90}
              max={90}
              value={s[k]}
              onChange={(e) => update({ ...s, [k]: +e.target.value })}
            />
          </label>
        ))}
        <button className={subtle} onClick={() => update({ ...initial, points: s.points })}>
          Reset enhancements
        </button>
      </fieldset>
      <div className={row}>
        <button className={button} disabled={busy || !preview} onClick={() => setBusy(true)}>
          {busy ? 'Processing…' : 'Apply crop'}
        </button>
        <button className={subtle} onClick={cancel}>
          Cancel crop
        </button>
      </div>
    </div>
  );
}
