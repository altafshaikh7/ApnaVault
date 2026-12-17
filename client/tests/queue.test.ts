import { ApiException } from '../src/types/api.js';
import { expect, it, vi } from 'vitest';
import { Queue, limits, summary, validate } from '../src/services/queue.js';
const file = (name: string) => new File(['%PDF-test'], name, { type: 'application/pdf' });
it('validates extensions, sizes and batch limits', () => {
  expect(validate(file('a.png'))).toBeTruthy();
  expect(validate(file('a.pdf'))).toBeUndefined();
  expect(() => new Queue().add(Array(limits.files + 1).fill(file('a.pdf')))).toThrow();
});
it('bounds concurrency, isolates errors and preserves request keys on retry', async () => {
  const keys: string[] = [];
  let peak = 0,
    active = 0;
  const q = new Queue(async (r) => {
    peak = Math.max(peak, ++active);
    keys.push(r.key);
    await new Promise((res) => setTimeout(res, 2));
    active--;
    if (r.file.name === '0.pdf' && keys.filter((k) => k === r.key).length === 1) throw Error('offline');
    return { id: r.key, message: '' };
  });
  const entries = q.add(
    Array.from({ length: 6 }, (_, i) => file(i + '.pdf')),
    { tags: 'group' },
  );
  q.patch(entries[1].key, { meta: { ...entries[1].meta, tags: 'custom' } });
  q.start(entries.map((e) => e.key));
  q.cancel(entries[5].key);
  await new Promise<void>((resolve) => {
    const done = () => {
      if (!q.active.size) resolve();
      else setTimeout(done, 3);
    };
    done();
  });
  expect(peak).toBeLessThanOrEqual(limits.workers);
  expect(summary(q.rows)).toMatchObject({ failed: 1, done: 4, cancelled: 1 });
  expect(q.rows[1].meta.tags).toBe('custom');
  q.start([entries[0].key]);
  await new Promise((res) => setTimeout(res, 30));
  expect(summary(q.rows)).toMatchObject({ done: 5, failed: 0 });
  expect(keys.at(-1)).toBe(entries[0].key);
});

it('cancels an active transfer and ignores late progress and results', async () => {
  let cancelled = false;
  const q = new Queue(async (row, signal, progress) => {
    await new Promise<void>((resolve) =>
      signal.addEventListener(
        'abort',
        () => {
          cancelled = true;
          resolve();
        },
        { once: true },
      ),
    );
    progress({ status: 'Processing', progress: 1 });
    return { id: row.key, message: '' };
  });
  const [entry] = q.add([file('active.pdf')]);
  q.start([entry.key]);
  q.cancel(entry.key);
  await vi.waitFor(() => expect(q.active.size).toBe(0));
  expect(cancelled).toBe(true);
  expect(summary(q.rows)).toMatchObject({ cancelled: 1, done: 0, saved: 0, loaded: 0 });
});
it('keeps a duplicate awaiting review while invalid and successful entries reach independent outcomes', async () => {
  const q = new Queue(async (entry) => {
    if (entry.file.name === 'copy.pdf')
      throw new ApiException('Review', 409, undefined, {
        kind: 'Exact duplicate',
        existing: { id: 'original' },
      });
    return { id: entry.key, message: '' };
  });
  const entries = q.add([file('copy.pdf'), file('bad.png'), file('good.pdf')]);
  q.start(entries.filter((r) => r.status === 'Queued').map((r) => r.key));
  await vi.waitFor(() => expect(q.active.size).toBe(0));
  expect(q.rows.map((r) => r.status)).toEqual(['Waiting for decision', 'Failed', 'Completed']);
  expect(q.rows[0].match?.existing.id).toBe('original');
  expect(summary(q.rows).saved).toBe(entries[2].file.size);
});
