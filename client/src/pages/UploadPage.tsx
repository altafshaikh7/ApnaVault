import { lazy, Suspense, useEffect, useState, useSyncExternalStore, useRef } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { UploadCloud, FolderOpen, CheckCircle2 } from 'lucide-react';
import { DOCUMENT_CATEGORIES } from '../types/document.js';
import { getDocumentStats, listFolders, listDocuments } from '../services/documentApi.js';
import { apiClient } from '../services/apiClient.js';
import {
  Queue,
  limits,
  summary,
  bytes,
  defaults,
  validate,
  type Entry,
  type Metadata,
} from '../services/queue.js';
import { Compare, LocalPreview, type Match } from './Duplicates.js';
import { button, subtle, control, panel, row, get } from './vaultUI.js';

const Scanner = lazy(() => import('../scanner/Scanner.js'));
type Choice = { id: string; name: string; items?: { id: string; label: string }[] };
type Options = { folders: Choice[]; profiles: Choice[] };
function Fields({
  options,
  value,
  change,
  common = false,
}: {
  options: Options;
  value: Partial<Metadata>;
  change: (v: Partial<Metadata>) => void;
  common?: boolean;
}) {
  const input = (k: keyof Metadata, label: string, type = 'text') => (
    <label className="grid gap-1 min-w-0">
      {label}
      <input
        maxLength={k === 'title' ? 200 : 2000}
        className={control}
        value={value[k] || ''}
        type={type}
        onChange={(e) => change({ [k]: e.target.value })}
      />
    </label>
  );
  const select = (k: keyof Metadata, label: string, items: Choice[], empty: string) => (
    <label className="grid gap-1 min-w-0">
      {label}
      <select
        className={control}
        value={value[k] ?? ''}
        onChange={(e) => change({ [k]: e.target.value })}
      >
        <option value="">{empty}</option>
        {items.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="grid sm:grid-cols-2 gap-3 text-xs">
      {!common && input('title', 'Document title')}
      {select(
        'category',
        'Category',
        DOCUMENT_CATEGORIES.map((c) => ({ id: c.id, name: c.label })),
        common ? 'Leave unchanged' : 'Select a category',
      )}
      {select('folderId', 'Folder', options.folders, common ? 'Leave unchanged' : 'Root library')}
      {options.profiles.length > 0 &&
        select(
          'profileId',
          'Private family profile',
          options.profiles,
          common ? 'Leave unchanged' : 'No profile',
        )}
      {!common && (
        <>
          {input('issueDate', 'Issue date', 'date')}
          {input('expiryDate', 'Expiry date', 'date')}
        </>
      )}
      {input('tags', 'Tags, separated by commas')}
      {input('description', 'Description')}
    </div>
  );
}

export function UploadPage() {
  const [params, setParams] = useSearchParams(),
    navigate = useNavigate();
  const [scanning, scan] = useState(false);
  const [queue] = useState(() => new Queue());
  const rows = useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot);
  const [options, setOptions] = useState<Options>({ folders: [], profiles: [] }),
    [common, edit] = useState<Partial<Metadata>>({}),
    [error, fail] = useState(''),
    [remaining, quota] = useState<number>(),
    [review, open] = useState(''),
    [busy, setBusy] = useState(false);
  const [targets, choose] = useState<Choice[]>(),
    [versionRow, selectRow] = useState('');
  function closeScan() {
    scan(false);
    if (params.has('scan')) {
      const next = new URLSearchParams(params);
      next.delete('scan');
      setParams(next, { replace: true });
    }
  }
  const folderInput = useRef<HTMLInputElement>(null),
    single = useRef('');
  const profile = options.profiles.find((p) => p.id === params.get('profile'));
  const destination = profile?.items?.find((i) => i.id === params.get('item'));
  const stats = summary(rows),
    active = rows.some(
      (r) =>
        r.ready || ['Uploading', 'Processing', 'Checking duplicates', 'Validating'].includes(r.status),
    );
  const current = rows.find((r) => r.key === review && r.match);
  const queued = rows.filter((r) => r.status === 'Queued' && !r.ready);
  const waiting = rows.filter((r) => r.status === 'Waiting for decision');
  useEffect(() => {
    folderInput.current?.setAttribute('webkitdirectory', '');
    void Promise.all([listFolders(), get<{ profiles: Choice[] }>('checklist')])
      .then(([folders, { profiles }]) => setOptions({ folders, profiles }))
      .catch(() => fail('Could not load folders or profiles. Refresh to retry.'));
    return queue.stop;
  }, [queue]);
  useEffect(() => {
    let live = true;
    if (!active)
      getDocumentStats()
        .then((s) => {
          if (live) quota(s.storageQuotaBytes - s.storageUsedBytes);
        })
        .catch(() => {
          if (live) quota(undefined);
        });
    return () => {
      live = false;
    };
  }, [active, stats.done]);
  useEffect(() => {
    const done = rows.find((r) => r.key === single.current && r.status === 'Completed');
    if (done && rows.length === 1 && !done.message) navigate('/documents/' + done.id);
    const next = rows.find((r) => r.status === 'Waiting for decision' && r.key === single.current);
    if (next) {
      single.current = '';
      queueMicrotask(() => open(next.key));
    }
  }, [rows, navigate]);
  function add(files: File[], extra: Partial<Metadata> = {}) {
    fail('');
    const item = params.get('item') || undefined;
    try {
      if (item && rows.length + files.length > 1)
        throw Error('Choose one file for this checklist item.');
      const changes = Object.fromEntries(Object.entries(common).filter(([, v]) => v));
      const added = queue.add(
        files,
        {
          ...defaults,
          ...(destination ? { title: destination.label, category: 'other' } : {}),
          folderId: params.get('folderId') || '',
          ...changes,
          ...extra,
          ...(item ? { profileId: params.get('profile') || '' } : {}),
        },
        item,
      );
      return added;
    } catch (e) {
      fail((e as Error).message);
    }
  }
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    add(Array.from(e.target.files || []));
    e.target.value = '';
  };
  function start(items: Entry[]) {
    fail('');
    for (const r of items) {
      if (r.item) {
        const profile = options.profiles.find((p) => p.id === r.meta.profileId),
          item = profile?.items?.find((i) => i.id === r.item);
        if (!item) {
          fail('Check the family profile and checklist item.');
          return;
        }
        if (
          !window.confirm(
            'Link this upload to ' +
              profile!.name +
              ' / ' +
              item.label +
              '? This replaces any existing link.',
          )
        )
          return;
      }
      if (
        r.version &&
        !window.confirm(
          'Save a new version? Existing metadata and sharing permissions will stay in effect.',
        )
      )
        return;
    }
    single.current = rows.length === 1 ? items[0]?.key : '';
    queue.start(items.map((r) => r.key));
    return true;
  }
  async function check(r: Entry) {
    if (queue.active.size >= limits.workers) {
      fail('Wait for a transfer to finish and try again.');
      return;
    }
    fail('');
    const ac = new AbortController();
    queue.active.set(r.key, ac);
    const data = new FormData();
    data.set('file', r.file);
    queue.patch(r.key, { status: 'Checking duplicates', message: '' });
    try {
      const { data: m } = await apiClient.post<{ data: Match }>('/documents/check', data, {
        signal: ac.signal,
      });
      if (ac.signal.aborted) return;
      if (m.existing) {
        queue.patch(r.key, { match: m, status: 'Waiting for decision' });
        open(r.key);
      } else
        queue.patch(r.key, {
          status: 'Queued',
          message: 'No match found. The server will recheck on save.',
        });
    } catch (e) {
      if (!ac.signal.aborted)
        queue.patch(r.key, { status: 'Queued', message: 'Check failed. ' + (e as Error).message });
    } finally {
      queue.active.delete(r.key);
      if (ac.signal.aborted)
        queue.patch(r.key, { status: 'Queued', message: 'Check cancelled. No file saved.' });
      queue.pump();
    }
  }
  function resolve(r: Entry, choice: 'skip' | 'version' | 'copy') {
    if (
      choice === 'copy' &&
      !window.confirm('Store an additional copy and count it against your quota?')
    )
      return;

    if (choice === 'skip') {
      open('');
      queue.patch(r.key, { status: 'Skipped', match: undefined, message: 'No file uploaded.' });
    } else {
      const patch =
        choice === 'version'
          ? { version: r.match!.existing.id, confirmMatch: undefined }
          : { version: undefined, confirmMatch: r.match!.existing.id };
      queue.patch(r.key, patch);
      if (!start([{ ...r, ...patch }]))
        queue.patch(r.key, { version: undefined, confirmMatch: undefined });
    }
  }
  async function restore(r: Entry) {
    setBusy(true);
    try {
      await apiClient.post('/vault/bin/' + r.match!.existing.id, { action: 'restore' });
      open('');
      queue.patch(r.key, {
        status: 'Skipped',
        id: r.match!.existing.id,
        match: undefined,
        message: 'Original restored. Upload skipped.',
      });
    } catch (e) {
      open('');
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="max-w-3xl mx-auto space-y-5 text-sm text-slate-700">
      <div className={row + ' justify-between'}>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Upload documents</h1>
        <Link className={subtle} to="/duplicates">
          Review duplicates
        </Link>
      </div>
      {params.has('item') && (
        <p role="status">
          {destination
            ? 'Checklist · ' + profile?.name + ' / ' + destination.label
            : 'Waiting for a matching profile and checklist item.'}
        </p>
      )}
      <section className={panel}>
        <label
          className="flex flex-col items-center cursor-pointer bg-slate-50 rounded-xl border-2 border-dashed border-slate-300 py-7 px-3 text-center hover:border-emerald-600 focus-within:ring-2"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            add(Array.from(e.dataTransfer.files));
          }}
        >
          <UploadCloud className="text-emerald-700 mb-3" />
          <strong>Choose files or drop them here</strong>
          <span className="text-xs mt-2">
            PDF, JPG or PNG · {bytes(limits.file)} each · Up to {limits.files} files or{' '}
            {bytes(limits.total)}
          </span>
          <input
            className="sr-only"
            type="file"
            aria-label="Choose files"
            multiple
            accept=".pdf,.jpg,.jpeg,.png"
            onChange={pick}
          />
        </label>
        <div className={row}>
          <input ref={folderInput} type="file" hidden multiple onChange={pick} />
          <button
            className={subtle + ' inline-flex gap-2 items-center'}
            onClick={() => folderInput.current?.click()}
          >
            <FolderOpen size={17} />
            Choose a folder
          </button>
          <button className={button} onClick={() => scan(true)}>
            Scan document
          </button>
          <span className="ml-auto text-xs">
            {remaining === undefined ? 'Quota checked on save' : bytes(remaining) + ' available'}
          </span>
        </div>
        <p className="text-xs text-slate-600">
          Check duplicates sends the selected file for comparison without saving it. Uploads are checked
          again before storage. Leaving this page clears unsaved files.
        </p>
      </section>
      {(scanning || params.has('scan')) && (
        <Suspense fallback={<p>Opening scanner…</p>}>
          <Scanner
            close={closeScan}
            enqueue={(file, meta) => {
              if (add([file], meta)) closeScan();
              else window.alert('Check batch limits. Download this scan before closing.');
            }}
          />
        </Suspense>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {rows.length > 1 && (
        <details className={panel}>
          <summary className="cursor-pointer font-semibold">
            Apply shared details to queued files
          </summary>
          <Fields options={options} common value={common} change={(v) => edit({ ...common, ...v })} />
          <button
            className={button}
            onClick={() => {
              const changes = Object.fromEntries(Object.entries(common).filter(([, v]) => v));
              for (const r of queued) queue.patch(r.key, { meta: { ...r.meta, ...changes } });
            }}
          >
            Apply to {queued.length} queued files
          </button>
        </details>
      )}
      {rows.map((r, i) => {
        const editable = !r.ready && ['Queued', 'Failed', 'Cancelled'].includes(r.status);
        const running = r.ready || ['Checking duplicates', 'Uploading', 'Validating'].includes(r.status);
        return (
          <article key={r.key} className={panel}>
            <div className={row}>
              {!validate(r.file) && <LocalPreview small file={r.file} />}
              <div className="flex-1 min-w-0">
                <h2 className="font-semibold break-all">{r.file.name}</h2>
                <p className="text-xs">
                  {bytes(r.file.size)} · {r.file.type}
                </p>
              </div>
              <span
                role="status"
                className={r.status === 'Failed' ? 'text-red-700' : 'text-emerald-800'}
              >
                {r.status}
              </span>
            </div>
            {r.message && <p className="text-xs">{r.message}</p>}
            {editable && !validate(r.file) && !r.version && (
              <Fields
                options={r.item ? { ...options, profiles: [] } : options}
                value={r.meta}
                change={(patch) => queue.patch(r.key, { meta: { ...r.meta, ...patch } })}
              />
            )}
            {editable && !validate(r.file) && !r.item && (
              <div className={row}>
                {versionRow === r.key || r.version ? (
                  <label className="min-w-0">
                    Save as{' '}
                    <select
                      className={control}
                      value={r.version || ''}
                      onChange={(e) => queue.patch(r.key, { version: e.target.value || undefined })}
                    >
                      <option value="">New document</option>
                      {targets?.map((t) => (
                        <option key={t.id} value={t.id}>
                          Version of {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <button
                    className={subtle}
                    onClick={async () => {
                      try {
                        choose((await listDocuments()).map((d) => ({ id: d.id, name: d.title })));
                        selectRow(r.key);
                      } catch {
                        fail('Could not load current documents.');
                      }
                    }}
                  >
                    Upload as new version
                  </button>
                )}
                {r.version && <p>Retains the target document’s metadata and sharing.</p>}
              </div>
            )}
            {r.progress > 0 && (
              <progress
                aria-label={r.file.name}
                className="w-full accent-emerald-600"
                value={r.progress}
                max={1}
              />
            )}
            <div className={row}>
              {r.match && r.status === 'Waiting for decision' && (
                <button className={button} onClick={() => open(r.key)}>
                  Review {r.match.kind.toLowerCase()}
                </button>
              )}
              {running && (
                <button className={subtle} onClick={() => queue.cancel(r.key)}>
                  Cancel upload
                </button>
              )}
              {r.id && (
                <Link className={subtle} to={'/documents/' + r.id}>
                  View document
                </Link>
              )}
              {editable && (
                <>
                  {r.status === 'Queued' ? (
                    !r.version && (
                      <button className={subtle} onClick={() => check(r)}>
                        Check duplicates
                      </button>
                    )
                  ) : (
                    <button className={subtle} onClick={() => start([r])}>
                      Retry
                    </button>
                  )}
                  {i > 0 && !active && (
                    <button
                      className={subtle}
                      onClick={() => {
                        const copy = rows.slice();
                        copy.splice(i, 1);
                        copy.splice(i - 1, 0, r);
                        queue.replace(copy);
                      }}
                    >
                      Move up
                    </button>
                  )}
                  <button
                    className="text-red-700 ml-auto"
                    onClick={() => queue.replace(rows.filter((x) => x !== r))}
                  >
                    Remove
                  </button>
                </>
              )}
            </div>
          </article>
        );
      })}
      {!!rows.length && (
        <section className={panel}>
          <p className={row}>
            <CheckCircle2 size={17} />
            {rows.length} selected · {stats.done} completed · {stats.failed} failed · {stats.skipped}{' '}
            skipped · {stats.cancelled} cancelled
          </p>
          <p>
            {bytes(stats.saved)} saved of {bytes(stats.total)} selected
          </p>
          {active && (
            <progress
              className="w-full accent-emerald-600"
              aria-label="Overall transfer"
              value={stats.loaded}
              max={stats.total || 1}
            />
          )}
          {remaining !== undefined && summary(queued).total > remaining && (
            <p role="alert">The batch exceeds available space. Files that fit can still upload.</p>
          )}
          <div className={row}>
            {!!queued.length && (
              <button className={button} onClick={() => start(queued)}>
                {rows.length === 1 ? 'Upload Document' : 'Upload queued files'}
              </button>
            )}
            {active && (
              <button className={subtle} onClick={queue.stop}>
                Cancel pending uploads
              </button>
            )}
            {!!stats.failed && (
              <button
                className={subtle}
                onClick={() => start(rows.filter((r) => r.status === 'Failed'))}
              >
                Retry failed files
              </button>
            )}
            {!!waiting.length && (
              <button className={subtle} onClick={() => waiting.forEach((r) => resolve(r, 'skip'))}>
                Skip all matches
              </button>
            )}
            {!!stats.done && (
              <button
                className={subtle}
                onClick={() => queue.replace(rows.filter((r) => r.status !== 'Completed'))}
              >
                Remove completed
              </button>
            )}
            {!active && (
              <button
                className={subtle}
                onClick={() => {
                  if (window.confirm('Clear this queue? Saved documents will be kept.'))
                    queue.replace([]);
                }}
              >
                Clear queue
              </button>
            )}
            <Link className={subtle} to="/documents">
              My documents
            </Link>
          </div>
        </section>
      )}
      {current?.match && (
        <Compare
          match={current.match}
          folders={options.folders}
          close={() => open('')}
          actions={
            <>
              <button disabled={busy} className={subtle} onClick={() => resolve(current, 'skip')}>
                Skip upload
              </button>
              {current.match.existing.inBin ? (
                <button disabled={busy} className={subtle} onClick={() => restore(current)}>
                  Restore existing
                </button>
              ) : (
                current.match.bits !== undefined &&
                !current.item && (
                  <button className={subtle} onClick={() => resolve(current, 'version')}>
                    Upload as new version
                  </button>
                )
              )}
              <button disabled={busy} className={button} onClick={() => resolve(current, 'copy')}>
                Upload anyway
              </button>
            </>
          }
        >
          <strong>{current.meta.title}</strong>
          <p className="text-xs">
            {current.meta.category} · {current.file.type} · {bytes(current.file.size)} ·{' '}
            {options.folders.find((f) => f.id === current.meta.folderId)?.name || 'Root library'} · New
            selection
          </p>
          <LocalPreview file={current.file} />
        </Compare>
      )}
    </div>
  );
}
