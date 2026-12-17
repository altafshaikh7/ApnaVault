import { apiClient, uploadMultipart } from './apiClient.js';
import { ApiException } from '../types/api.js';
import type { Match } from '../pages/Duplicates.js';

export const bytes = (n: number) =>
  n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KiB' : (n / 1048576).toFixed(2) + ' MiB';
const limit = (n: unknown, fallback: number) =>
  Math.min(fallback, Math.max(1, Math.floor(Number(n) || fallback)));
export const limits = {
  files: limit(import.meta.env.VITE_BATCH_COUNT, 25),
  total: limit(import.meta.env.VITE_BATCH_MIB, 80) * 1048576,
  file: limit(import.meta.env.VITE_FILE_MIB, 10) * 1048576,
  workers: limit(import.meta.env.VITE_UPLOAD_CONCURRENCY, 3),
};
export const defaults = { folderId: '', profileId: '', description: '', tags: '', category: 'identity' };
export type Metadata = typeof defaults & { title: string; issueDate: string; expiryDate: string };
export type Entry = {
  file: File;
  key: string;
  meta: Metadata;
  progress: number;
  status:
    | 'Queued'
    | 'Validating'
    | 'Checking duplicates'
    | 'Waiting for decision'
    | 'Uploading'
    | 'Processing'
    | 'Completed'
    | 'Failed'
    | 'Cancelled'
    | 'Skipped';
  message?: string;
  match?: Match;
  confirmMatch?: string;
  version?: string;
  id?: string;
  item?: string;
  ready?: boolean;
};
export function validate(file: File) {
  if (!file.size || file.size > limits.file) return 'Choose a nonempty file up to ' + bytes(limits.file);
  if (
    !{ 'image/jpeg': /\.jpe?g$/i, 'image/png': /\.png$/i, 'application/pdf': /\.pdf$/i }[
      file.type
    ]?.test(file.name)
  )
    return 'Choose a PDF, JPEG or PNG with a matching extension.';
}
export function summary(rows: Entry[]) {
  const count = (s: Entry['status']) => rows.filter((r) => r.status === s).length;
  const sum = (v: (r: Entry) => number) => rows.reduce((n, r) => n + v(r), 0);
  return {
    total: sum((r) => r.file.size),
    loaded: sum((r) => r.file.size * r.progress),
    saved: sum((r) => (r.status === 'Completed' ? r.file.size : 0)),
    done: count('Completed'),
    failed: count('Failed'),
    cancelled: count('Cancelled'),
    skipped: count('Skipped'),
  };
}
export async function transfer(entry: Entry, signal: AbortSignal, update: (p: Partial<Entry>) => void) {
  const { file, meta, key, version, item } = entry;
  const error = validate(file);
  if (error) throw Error(error);
  if (!meta.title.trim() || (meta.issueDate && meta.expiryDate && meta.expiryDate < meta.issueDate))
    throw Error('Check the title and date order.');
  const form = new FormData();
  form.set('file', file);
  form.set('requestKey', key);
  if (!version) {
    for (const [k, v] of Object.entries(meta)) if (v && k !== 'tags') form.set(k, v);
    form.set(
      'tags',
      JSON.stringify(
        meta.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    );
    if (entry.confirmMatch) form.set('confirmMatch', entry.confirmMatch);
  }
  for (let attempt = 0; ; attempt++) {
    try {
      update({ status: 'Uploading', progress: 0 });
      const result = await uploadMultipart<{ document: { id: string } }>(
        version ? '/vault/versions/' + version : '/documents',
        form,
        signal,
        (progress) => update({ progress, status: progress === 1 ? 'Processing' : 'Uploading' }),
      );
      const id = version || result.document.id;
      let message = '';
      if (item && meta.profileId) {
        try {
          await apiClient.post('/vault/checklist', {
            action: 'item',
            item,
            id: meta.profileId,
            document: id,
          });
        } catch {
          message = 'Saved. Open the checklist to link this document manually.';
        }
      }
      return { id, message };
    } catch (e) {
      if (!(e instanceof ApiException && (e.details as { busy?: boolean })?.busy && attempt < 4))
        throw e;
      update({ status: 'Checking duplicates' });
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      signal.throwIfAborted();
    }
  }
}
export class Queue {
  rows: Entry[] = [];
  active = new Map<string, AbortController>();
  listeners = new Set<() => void>();
  snapshot = () => this.rows;
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };
  constructor(send = transfer) {
    this.send = send;
  }
  send: typeof transfer;
  replace(rows: Entry[]) {
    this.rows = rows;
    this.listeners.forEach((cb) => cb());
  }
  patch(key: string, p: Partial<Entry>) {
    this.replace(this.rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
  }
  add(files: File[], meta: Partial<Metadata> = {}, item?: string) {
    if (
      files.length + this.rows.length > limits.files ||
      summary(this.rows).total + files.reduce((n, f) => n + f.size, 0) > limits.total
    )
      throw Error('Batch limit reached. Remove files or start another batch.');
    const entries = files.map((file): Entry => ({
      key: crypto.randomUUID(),
      file,
      item,
      progress: 0,
      status: validate(file) ? 'Failed' : 'Queued',
      message: validate(file),
      meta: {
        ...defaults,
        title: file.name.replace(/\.[^.]*$/, ''),
        issueDate: '',
        expiryDate: '',
        ...meta,
      },
    }));
    this.replace([...this.rows, ...entries]);
    return entries;
  }
  start(keys: string[]) {
    this.replace(
      this.rows.map((r) =>
        keys.includes(r.key) &&
        !this.active.has(r.key) &&
        ['Queued', 'Failed', 'Cancelled', 'Waiting for decision'].includes(r.status)
          ? { ...r, ready: true, status: 'Queued', progress: 0, message: '', match: undefined }
          : r,
      ),
    );
    this.pump();
  }
  cancel(key: string) {
    const entry = this.rows.find((r) => r.key === key);
    if (!entry || ['Completed', 'Skipped', 'Processing'].includes(entry.status)) return;
    this.patch(key, {
      status: 'Cancelled',
      ready: false,
      message: this.active.has(key)
        ? 'Transfer stopped. Retry with the same key if the server received it.'
        : '',
    });
    this.active.get(key)?.abort();
  }
  stop = () => {
    for (const r of this.rows) if (r.ready || this.active.has(r.key)) this.cancel(r.key);
  };
  pump() {
    while (this.active.size < limits.workers) {
      const entry = this.rows.find((r) => r.ready && !this.active.has(r.key));
      if (!entry) return;
      const ac = new AbortController();
      this.active.set(entry.key, ac);
      this.patch(entry.key, { status: 'Validating', ready: false });
      const update = (p: Partial<Entry>) => {
        if (!ac.signal.aborted) this.patch(entry.key, p);
      };
      void this.send(entry, ac.signal, update)
        .then((info) => update({ ...info, status: 'Completed', progress: 1 }))
        .catch((e) => {
          const match = e instanceof ApiException ? (e.details as Match) : undefined;
          update(
            match?.existing
              ? { status: 'Waiting for decision', match, progress: 0 }
              : { status: 'Failed', message: e.message || 'Upload failed', progress: 0 },
          );
        })
        .finally(() => {
          this.active.delete(entry.key);
          this.pump();
        });
    }
  }
}
