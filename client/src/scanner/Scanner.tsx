import { useState, useEffect, useRef } from 'react';
import { inspectImage } from '../services/imageBounds.js';
import { Modal } from '../components/common/Modal.js';
import { button, row, subtle, control } from '../pages/vaultUI.js';
import { bytes, limits, type Metadata } from '../services/queue.js';
import { frame, jpeg, startCamera, stopStream } from './camera.js';
import { detect } from './vision.js';
import { Editor, Photo } from './Editor.js';
import { analyze, processPage, type Page } from './process.js';
import { initial } from './render.js';
import { available, suggestions } from './ocr.js';
import { pdf, reorder } from './pdf.js';

function Camera({ capture, close }: { capture: (blob: Blob) => void; close: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [front, switchSide] = useState(false),
    [error, fail] = useState(''),
    [info, guide] = useState<ReturnType<typeof detect>>(),
    [light, torch] = useState<boolean>(),
    [ready, setReady] = useState(false);
  useEffect(() => {
    const ac = new AbortController(),
      v = video.current!;
    let stream: MediaStream | undefined, timer: number | undefined;
    const stop = () => {
      ac.abort();
      clearInterval(timer);
      stopStream(stream);
      v.srcObject = null;
    };
    const visibility = () => {
      if (document.hidden) {
        stop();
        setReady(false);
        fail('Camera paused. Close and reopen to resume.');
      }
    };
    document.addEventListener('visibilitychange', visibility);
    void startCamera(front, ac.signal)
      .then(async (s) => {
        if (ac.signal.aborted) {
          stopStream(s);
          return;
        }
        stream = s;
        v.srcObject = s;
        await v.play();
        if (ac.signal.aborted) return;
        setReady(true);
        const caps = s.getVideoTracks()[0].getCapabilities?.() as MediaTrackCapabilities & {
          torch?: boolean;
        };
        torch(caps?.torch ? false : undefined);
        timer = window.setInterval(() => {
          if (v.readyState < 2) return;
          try {
            const ctx = frame(v, 256);
            guide(detect(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height)));
          } catch {
            clearInterval(timer);
          }
        }, 350);
      })
      .catch((e) => {
        if (!ac.signal.aborted) {
          fail(e.message);
          stop();
        }
      });
    return () => {
      stop();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [front]);
  async function toggle() {
    try {
      const track = (video.current!.srcObject as MediaStream).getVideoTracks()[0];
      await track.applyConstraints({ advanced: [{ torch: !light } as MediaTrackConstraintSet] });
      torch(!light);
    } catch {
      fail('Light unavailable on this camera.');
    }
  }
  return (
    <div className="space-y-3">
      <div className="relative mx-auto w-fit">
        <video muted autoPlay playsInline ref={video} className="max-w-full max-h-[50vh] rounded-xl" />
        {info?.corners && (
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1 1" preserveAspectRatio="none">
            <polygon
              fill="none"
              stroke="#34d399"
              strokeWidth=".008"
              points={info.corners.map((p) => p.x + ',' + p.y).join(' ')}
            />
          </svg>
        )}
      </div>
      <p role="status">
        {error ||
          info?.warnings.join(' · ') ||
          (info?.corners ? 'Document detected' : 'Align all four corners')}
      </p>
      <div className={row}>
        <button
          className={button}
          disabled={!ready}
          onClick={async () => {
            try {
              capture(await jpeg(frame(video.current!, 3000).canvas, 0.96));
            } catch {
              fail('Wait for camera and retry.');
            }
          }}
        >
          Capture
        </button>
        <button
          className={subtle}
          onClick={() => {
            setReady(false);
            fail('');
            guide(undefined);
            torch(undefined);
            switchSide(!front);
          }}
        >
          Switch camera
        </button>
        {light !== undefined && (
          <button className={subtle} onClick={toggle}>
            {light ? 'Light off' : 'Light on'}
          </button>
        )}
        <button className={subtle} onClick={close}>
          Close camera
        </button>
      </div>
    </div>
  );
}
const cap = (value: unknown, limit: number) =>
  Math.max(1, Math.min(limit, Math.floor(Number(value) || limit)));
const maxPages = cap(import.meta.env.VITE_SCAN_PAGES, 15),
  maxSize = cap(import.meta.env.VITE_SCAN_MIB, 60) * 1048576;
type Props = { close: () => void; enqueue: (file: File, meta: Partial<Metadata>) => void };
export default function Scanner({ close, enqueue }: Props) {
  const [pages, set] = useState<Page[]>([]),
    [camera, open] = useState(false),
    [at, index] = useState(-1),
    [original, edit] = useState<Blob>(),
    [error, fail] = useState(''),
    [file, output] = useState<File>(),
    [paper, format] = useState('A4'),
    [quality, adjust] = useState(0.82),
    [busy, wait] = useState(false);
  const [suggestion, offer] = useState<Partial<Metadata>>(),
    [useSuggestion, accept] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  function change(next: Page[]) {
    if (
      next.length > maxPages ||
      next.reduce((sum, p) => sum + p.original.size + p.image.size, 0) > maxSize
    )
      throw Error('Scan limit reached. Split this document.');
    offer(undefined);
    accept(false);
    set(next);
    output(undefined);
    fail('');
  }
  function finish(page: Page) {
    try {
      change(at < 0 ? [...pages, page] : pages.map((p, i) => (at === i ? page : p)));
      edit(undefined);
      index(-1);
    } catch (e) {
      fail((e as Error).message);
      edit(undefined);
    }
  }
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    fail('');
    wait(true);
    job.current = new AbortController();
    try {
      await work(job.current.signal);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function load(files: File[]) {
    if (!files.length) return;
    if (files.length === 1) {
      void run(async (signal) => {
        const f = files[0];
        if (
          pages.length >= maxPages ||
          f.size > 16 * 1048576 ||
          pages.reduce((sum, p) => sum + p.original.size + p.image.size, f.size) > maxSize
        )
          throw Error('Split the scan or choose a smaller photo.');
        await inspectImage(f, 16);
        signal.throwIfAborted();
        index(-1);
        edit(f);
      });
      return;
    }
    void run(async (signal) => {
      const next = pages.slice();
      if (next.length + files.length > maxPages) throw Error('Too many pages.');
      let total = next.reduce((s, p) => s + p.original.size + p.image.size, 0);
      for (const f of files) {
        if (total + f.size > maxSize) throw Error('Split the scan into smaller batches.');
        const { corners } = await analyze(f);
        const page = await processPage(
          f,
          {
            ...initial,
            points: corners ?? [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
            ],
          },
          signal,
        );
        total += page.image.size + f.size;
        next.push(page);
      }
      change(next);
    });
  }
  function generate(asImage: boolean) {
    void run(async (signal) => {
      const rendered = [];
      for (const p of pages) {
        const r = await processPage(p.original, p.settings, signal, false, quality);
        rendered.push({ width: r.width, height: r.height, image: r.image });
      }
      const blob = asImage ? rendered[0].image : pdf(rendered, paper);
      output(
        new File([blob], 'Scan-' + new Date().toISOString().slice(0, 10) + (asImage ? '.jpg' : '.pdf'), {
          type: blob.type,
        }),
      );
    });
  }
  function dismiss() {
    if (!(pages.length || original) || window.confirm('Discard this unsaved scan?')) close();
  }
  return (
    <Modal
      title="Scan document"
      description="Images stay on this device until you choose to check or upload them."
      maxWidth="xl"
      isOpen
      onClose={dismiss}
    >
      <div className="space-y-4 text-sm text-slate-700">
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {original ? (
          <Editor
            original={original}
            previous={pages[at]?.original === original ? pages[at] : undefined}
            save={finish}
            cancel={() => {
              edit(undefined);
              index(-1);
            }}
          />
        ) : camera ? (
          <Camera
            capture={(b) => {
              open(false);
              edit(b);
            }}
            close={() => {
              open(false);
              index(-1);
            }}
          />
        ) : (
          <fieldset className="min-w-0 space-y-4" disabled={busy}>
            <div className={row}>
              <button
                className={button}
                disabled={pages.length >= maxPages}
                onClick={() => {
                  index(-1);
                  open(true);
                }}
              >
                Open camera
              </button>
              <label className={subtle + ' cursor-pointer focus-within:ring-2'}>
                Import images
                <input
                  aria-label="Import scan images"
                  type="file"
                  accept="image/jpeg,image/png"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    load(Array.from(e.target.files || []));
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            <p>
              {pages.length} of {maxPages} pages · {bytes(maxSize)} working limit
            </p>
            {!!pages.length && (
              <>
                <p>Review the edges and order before exporting. Open each page to adjust its crop.</p>
                <div className="grid grid-cols-2 gap-3">
                  {pages.map((p, i) => (
                    <div key={i} className="rounded-lg border border-slate-200 p-2 space-y-2">
                      <button
                        className="w-full"
                        onClick={() => {
                          index(i);
                          edit(p.original);
                        }}
                      >
                        <Photo
                          blob={p.image}
                          alt={'Page ' + (i + 1)}
                          style="h-32 w-full object-contain"
                        />
                        Edit page {i + 1}
                      </button>
                      <div className={row + ' text-xs'}>
                        {i > 0 && (
                          <button onClick={() => change(reorder(pages, i, i - 1))}>Earlier</button>
                        )}
                        {i < pages.length - 1 && (
                          <button onClick={() => change(reorder(pages, i, i + 1))}>Later</button>
                        )}
                        <button
                          onClick={() => {
                            index(i);
                            open(true);
                          }}
                        >
                          Retake
                        </button>
                        <button
                          className="text-red-700"
                          onClick={() => change(pages.filter((_, j) => j !== i))}
                        >
                          Remove page
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className={row}>
                  <select
                    aria-label="Paper"
                    className={control}
                    value={paper}
                    onChange={(e) => {
                      format(e.target.value);
                      output(undefined);
                    }}
                  >
                    {['A4', 'Letter', 'Original'].map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Quality"
                    className={control}
                    value={quality}
                    onChange={(e) => {
                      adjust(+e.target.value);
                      output(undefined);
                    }}
                  >
                    <option value="0.96">High quality</option>
                    <option value="0.82">Balanced</option>
                    <option value="0.57">Compressed</option>
                  </select>
                  <button className={button} onClick={() => generate(false)}>
                    Generate PDF
                  </button>
                  {pages.length === 1 && (
                    <button className={subtle} onClick={() => generate(true)}>
                      Generate JPEG
                    </button>
                  )}
                </div>
                {file && (
                  <div className="space-y-2 bg-slate-50 p-3 rounded-lg">
                    <p className="font-semibold">Review your scan</p>
                    <p>
                      {file.name} · {bytes(file.size)} · {pages.length} page(s)
                    </p>
                    <p className="text-xs">
                      Review metadata, check duplicates or choose a version in the upload queue. Adding
                      this file to the queue closes the editor.
                    </p>
                    {available ? (
                      <button
                        className={subtle}
                        onClick={() => run(async () => offer(await suggestions(pages[0].image)))}
                      >
                        Suggest details from first page
                      </button>
                    ) : (
                      <p className="text-xs">Device OCR unavailable. Enter details in the queue.</p>
                    )}
                    {suggestion &&
                      (Object.keys(suggestion).length ? (
                        <label className="block">
                          <input
                            type="checkbox"
                            checked={useSuggestion}
                            onChange={(e) => accept(e.target.checked)}
                          />{' '}
                          Use tentative keyword and date suggestions ·{' '}
                          {Object.values(suggestion).join(' · ')}
                        </label>
                      ) : (
                        <p>No clear suggestions found.</p>
                      ))}
                    <div className={row}>
                      <button className={subtle} onClick={() => output(undefined)}>
                        Return to editing
                      </button>
                      <button
                        className={subtle}
                        onClick={() => {
                          const a = document.createElement('a');
                          const url = URL.createObjectURL(file);
                          a.download = file.name;
                          a.href = url;
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(url), 3000);
                        }}
                      >
                        Download
                      </button>
                      {file.size > limits.file ? (
                        <span>Reduce quality or split to upload.</span>
                      ) : (
                        <button
                          className={button}
                          onClick={() =>
                            enqueue(file, { category: 'other', ...(useSuggestion ? suggestion : {}) })
                          }
                        >
                          Add to upload queue
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </fieldset>
        )}
        {busy && <p role="status">Processing pages locally…</p>}
        <button className={subtle} onClick={dismiss}>
          Cancel scan
        </button>
      </div>
    </Modal>
  );
}
