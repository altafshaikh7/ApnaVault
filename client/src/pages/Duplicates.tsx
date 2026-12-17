import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../components/common/Modal.js';
import { apiClient } from '../services/apiClient.js';
import { deleteDocument, getDocumentDownloadUrl, getDocumentPreview } from '../services/documentApi.js';
import { button, control, panel, row, subtle } from './vaultUI.js';

type RecordInfo = {
  id: string;
  title: string;
  fileSize: number;
  category: string;
  createdAt: string;
  mimeType: string;
  folderId?: string;
  inBin: boolean;
};
type Evidence = { kind: string; bits?: number };
export type Match = Evidence & { existing: RecordInfo };
type Group = Evidence & { items: RecordInfo[]; potential: number; more?: boolean };
type Results = { groups: Group[]; folders: Folder[]; pending: number; hasNext: boolean };
type Folder = { id: string; name: string };
import { inspectImage } from '../services/imageBounds.js';
import { bytes } from '../services/queue.js';
const evidence = (g: Evidence) =>
  g.bits === undefined
    ? 'SHA-256 matches. Metadata and history may differ.'
    : g.bits + ' of 64 visual bits differ. Check the contents before deciding.';

export function LocalPreview({ file, small = false }: { file: File; small?: boolean }) {
  const [url, set] = useState('');
  useEffect(() => {
    let live = true,
      link = '';
    const safe = file.type === 'application/pdf' ? Promise.resolve() : inspectImage(file);
    safe
      .then(() => {
        if (live) {
          link = URL.createObjectURL(file);
          set(link);
        }
      })
      .catch(() => {
        if (live) set('invalid');
      });
    return () => {
      live = false;
      if (link) URL.revokeObjectURL(link);
    };
  }, [file]);
  if (!url || url === 'invalid') return <span>{url ? 'Preview unavailable' : 'Checking file'}</span>;
  return file.type === 'application/pdf' ? (
    small ? (
      <span className="bg-red-50 p-2 text-red-800 rounded">PDF</span>
    ) : (
      <iframe sandbox="" title="Selected PDF" className="w-full h-56" src={url} />
    )
  ) : (
    <img
      loading="lazy"
      src={url}
      alt="Selected file"
      className={small ? 'size-12 rounded object-contain' : 'w-full h-56 object-contain'}
    />
  );
}

function Existing({
  doc,
  folders,
  preview = false,
}: {
  doc: RecordInfo;
  folders: Folder[];
  preview?: boolean;
}) {
  const [url, set] = useState(''),
    [error, fail] = useState('');
  useEffect(() => {
    let live = true;
    if (preview && !doc.inBin)
      getDocumentPreview(doc.id)
        .then((p) => {
          if (live) set(p.url);
        })
        .catch(() => fail('Preview unavailable'));
    return () => {
      live = false;
    };
  }, [doc.id, preview, doc.inBin]);
  return (
    <div className="min-w-0 space-y-2 text-xs break-words">
      <strong className="text-sm">{doc.title}</strong>
      <p>
        {doc.category} · {doc.mimeType} · {bytes(doc.fileSize)}
      </p>
      <p>
        {doc.folderId
          ? folders.find((f) => f.id === doc.folderId)?.name || 'Original folder'
          : 'Root library'}{' '}
        · {new Date(doc.createdAt).toLocaleDateString()}
      </p>
      {doc.inBin ? (
        <p>In recycle bin. Restore to view.</p>
      ) : (
        <>
          {url &&
            (doc.mimeType === 'application/pdf' ? (
              <iframe title={doc.title} src={url} className="w-full h-56" />
            ) : (
              <img className="w-full h-56 object-contain" src={url} alt={doc.title} />
            ))}
          <div className={row}>
            <Link
              className={subtle}
              to={'/documents/' + doc.id}
              target="_blank"
              rel="noopener noreferrer"
            >
              View existing
            </Link>
            <button
              className={subtle}
              onClick={() =>
                getDocumentDownloadUrl(doc.id)
                  .then((link) => {
                    const a = document.createElement('a');
                    a.href = link;
                    a.rel = 'noreferrer';
                    a.target = '_blank';
                    a.click();
                  })
                  .catch(() => fail('Download unavailable'))
              }
            >
              Download
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}

export function Compare({
  match,
  folders,
  close,
  children,
  actions,
}: {
  match: Match;
  folders: Folder[];
  close: () => void;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <Modal
      isOpen
      title={match.kind}
      description={evidence(match)}
      onClose={close}
      maxWidth="xl"
      footer={<div className={row}>{actions}</div>}
    >
      <div className="grid sm:grid-cols-2 gap-4 text-sm">
        <div className="space-y-2 min-w-0 break-words">{children}</div>
        <Existing key={match.existing.id} doc={match.existing} folders={folders} preview />
      </div>
    </Modal>
  );
}

function Review({
  group,
  folders,
  reload,
}: {
  group: Group;
  folders: Folder[];
  reload: (notice: string) => void;
}) {
  const [keep, setKeep] = useState(group.items[0]),
    [compare, setCompare] = useState<RecordInfo>(),
    [selected, select] = useState<string[]>([]),
    [busy, setBusy] = useState(false);
  async function move() {
    if (
      !window.confirm(
        'Move ' +
          selected.length +
          ' selected document(s) and their histories to the recycle bin? They retain storage for 30 days.',
      )
    )
      return;
    setBusy(true);
    let moved = 0;
    for (const id of selected)
      if (id !== keep.id) {
        try {
          await deleteDocument(id);
          moved++;
        } catch {
          break;
        }
      }
    reload(
      'Moved ' +
        moved +
        ' of ' +
        selected.length +
        ' to the bin.' +
        (moved !== selected.length ? ' Review the remaining files.' : ''),
    );
  }
  return (
    <section className={panel}>
      <h2 className="font-semibold text-base">
        {group.kind} · {group.items.length} documents
      </h2>
      <p>{evidence(group)}</p>
      {group.potential > 0 && (
        <p>
          Keeping the oldest copy could recover {bytes(group.potential)} after final cleanup, including
          other copies’ versions. Moving files to the bin releases 0 B today.
        </p>
      )}
      {group.more && <p>Showing the first 50 copies.</p>}
      {group.items.map((d) => (
        <div key={d.id} className="border-t border-slate-200 pt-3 flex flex-wrap gap-4 justify-between">
          <Existing doc={d} folders={folders} />
          <div className={row}>
            <button
              disabled={busy}
              className={d === keep ? button : subtle}
              aria-pressed={keep === d}
              onClick={() => {
                setKeep(d);
                select([]);
              }}
            >
              {d === keep ? 'Keeping' : 'Keep this'}
            </button>
            {d !== keep && (
              <>
                <label>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={selected.includes(d.id)}
                    onChange={(e) =>
                      select(
                        e.target.checked ? [...selected, d.id] : selected.filter((id) => id !== d.id),
                      )
                    }
                  />{' '}
                  Select
                </label>
                <button className={subtle} onClick={() => setCompare(d)}>
                  Compare
                </button>
              </>
            )}
          </div>
        </div>
      ))}
      <button className={button} disabled={!selected.length || busy} onClick={move}>
        Move selected to recycle bin
      </button>
      {compare && (
        <Compare
          match={{ ...group, existing: compare }}
          folders={folders}
          close={() => setCompare(undefined)}
          actions={
            <button className={button} onClick={() => setCompare(undefined)}>
              Done
            </button>
          }
        >
          <Existing doc={keep} folders={folders} preview />
        </Compare>
      )}
    </section>
  );
}
export function Duplicates() {
  const [result, set] = useState<Results>(),
    [q, search] = useState(''),
    [kind, filter] = useState('all'),
    [sort, order] = useState('date'),
    [page, go] = useState(1),
    [revision, refresh] = useState(0),
    [notice, notify] = useState(''),
    [error, fail] = useState('');
  function reload(message: string) {
    notify(message);
    refresh((n) => n + 1);
  }
  useEffect(() => {
    const ac = new AbortController();
    const t = setTimeout(() => {
      set(undefined);
      fail('');
      void apiClient
        .get<{ data: Results }>('/documents/duplicates', {
          params: { q, kind, sort, page },
          signal: ac.signal,
        })
        .then((r) => {
          if (!ac.signal.aborted) set(r.data);
        })
        .catch((e) => {
          if (!ac.signal.aborted) fail(e.message);
        });
    }, 240);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [q, kind, sort, page, revision]);
  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <h1 className="text-2xl font-bold">Duplicate documents</h1>
      <div className={row}>
        <input
          className={control}
          aria-label="Search titles"
          placeholder="Search titles"
          maxLength={100}
          value={q}
          onChange={(e) => {
            search(e.target.value);
            go(1);
          }}
        />
        <select
          className={control}
          value={kind}
          aria-label="Match type"
          onChange={(e) => {
            filter(e.target.value);
            go(1);
          }}
        >
          <option value="all">All matches</option>
          <option value="exact">Exact</option>
          <option value="visual">Visual</option>
        </select>
        <select
          className={control}
          value={sort}
          aria-label="Sort"
          onChange={(e) => {
            order(e.target.value);
            go(1);
          }}
        >
          <option value="date">Newest first</option>
          <option value="size">Largest first</option>
          <option value="name">Title</option>
        </select>
      </div>
      <p role="status">{notice}</p>
      {error ? (
        <p role="alert">
          {error}{' '}
          <button className={subtle} onClick={() => reload('')}>
            Retry
          </button>
        </p>
      ) : !result ? (
        <p>Checking your library…</p>
      ) : (
        <>
          <p className="text-sm">
            {new Set(result.groups.flatMap((g) => g.items.map((i) => i.id))).size} documents in{' '}
            {result.groups.length} groups on this page · {result.pending} documents awaiting
            fingerprinting
          </p>
          {!result.groups.length && <p className={panel}>No matches in this set of documents.</p>}
          {result.groups.map((g) => (
            <Review
              key={g.items.map((d) => d.id).join('/')}
              group={g}
              folders={result.folders}
              reload={reload}
            />
          ))}
          <div className={row}>
            <button className={button} disabled={page <= 1} onClick={() => go(page - 1)}>
              Previous
            </button>
            Page {page}
            <button className={button} disabled={!result.hasNext} onClick={() => go(page + 1)}>
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}
