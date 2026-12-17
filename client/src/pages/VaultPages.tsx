import { Page } from './VaultPage.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../services/apiClient.js';
import { button, control, subtle, panel, row, date, size, useVault } from './vaultUI.js';

export type Grant = {
  id: string;
  title: string;
  incoming: boolean;
  recipient: string;
  member: string;
  owner: string;
  permission: string;
  date: string;
  workspaceId: string;
};
export function Shared() {
  const { data, feedback } = useVault<Grant[]>('shared');
  const [incoming, set] = useState(true);
  const [q, search] = useState('');
  const visible = data?.filter(
    (g) => g.incoming === incoming && g.title.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <Page title="Shared documents">
      <div className={row}>
        {[true, false].map((v) => (
          <button
            key={String(v)}
            aria-pressed={incoming === v}
            className={incoming === v ? button : control}
            onClick={() => set(v)}
          >
            {v ? 'Shared with me' : 'Shared by me'}
          </button>
        ))}
        <input
          aria-label="Search shares"
          placeholder="Search titles"
          className={control}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {feedback}
      {visible?.length === 0 && <p>No matching shares.</p>}
      {visible?.map((g) => (
        <div key={g.id + g.recipient} className={panel}>
          <Link className={subtle} to={'/documents/' + g.id}>
            {g.title}
          </Link>
          <p>
            {g.owner} → {g.member} · {g.permission} · {date(g.date)}
          </p>
          {!incoming && (
            <Link className={subtle} to={'/documents/' + g.id + '?share=1'}>
              Manage access
            </Link>
          )}
        </div>
      ))}
    </Page>
  );
}

type Trash = {
  id: string;
  title: string;
  type: string;
  size: number;
  deleted: string;
  purgeAt: string;
  deletedBy: string;
  folder: string;
  purging?: boolean;
};
export function Bin() {
  const { data, feedback, ask, busy } = useVault<Trash[]>('bin');
  const [ids, select] = useState<string[]>([]);
  const [q, search] = useState('');
  const [sort, order] = useState('Recent');
  const [now] = useState(Date.now);
  const visible = data
    ?.filter((d) => d.title.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) =>
      sort === 'Title'
        ? a.title.localeCompare(b.title)
        : sort === 'Oldest'
          ? a.deleted.localeCompare(b.deleted)
          : b.deleted.localeCompare(a.deleted),
    );
  const act = (action: 'restore' | 'purge', list: string[]) =>
    ask(
      (action === 'purge' ? 'Permanently delete all versions of' : 'Restore') +
        ' ' +
        list.length +
        ' document(s)?',
      async () => {
        for (const id of list) {
          await apiClient.post('/vault/bin/' + id, { action });
          select((old) => old.filter((v) => v !== id));
        }
      },
    );
  return (
    <Page title="Recycle bin">
      <p>Files and versions count toward storage until permanently deleted after 30 days.</p>
      <div className={row}>
        <input
          aria-label="Search bin"
          className={control}
          placeholder="Search titles"
          onChange={(e) => search(e.target.value)}
        />
        <select aria-label="Order" className={control} onChange={(e) => order(e.target.value)}>
          <option>Recent</option>
          <option>Oldest</option>
          <option>Title</option>
        </select>
        <button disabled={busy || !ids.length} className={button} onClick={() => act('restore', ids)}>
          Restore selected
        </button>
        <button disabled={busy || !ids.length} className={control} onClick={() => act('purge', ids)}>
          Delete selected
        </button>
        {!!data?.length && (
          <button
            disabled={busy}
            className="text-red-700"
            onClick={() =>
              act(
                'purge',
                data.map((d) => d.id),
              )
            }
          >
            Empty entire bin
          </button>
        )}
      </div>
      {feedback}
      {visible?.length === 0 && <p>No matching deleted documents.</p>}
      {visible?.map((d) => (
        <div className={panel} key={d.id}>
          <label className="font-semibold">
            <input
              type="checkbox"
              checked={ids.includes(d.id)}
              onChange={(e) => select(e.target.checked ? [...ids, d.id] : ids.filter((v) => v !== d.id))}
            />{' '}
            {d.title}
          </label>
          <p>
            {d.folder} · {d.type} · {size(d.size)} · {d.deletedBy} · {date(d.deleted)}
          </p>
          <div className={row}>
            {d.purging ? (
              'Cleanup pending'
            ) : (
              <>
                <span>{Math.max(0, Math.ceil((Date.parse(d.purgeAt) - now) / 86400000))} days left</span>
                <button disabled={busy} className={subtle} onClick={() => act('restore', [d.id])}>
                  Restore
                </button>
              </>
            )}
            <button disabled={busy} className="text-red-700" onClick={() => act('purge', [d.id])}>
              Delete permanently
            </button>
          </div>
        </div>
      ))}
    </Page>
  );
}
type EventRow = {
  id: string;
  actor: string;
  action: string;
  title?: string;
  date: string;
  category: string;
};
type Options = {
  actors: { id: string; name: string }[];
  documents: { id: string; title: string }[];
  actions: string[];
};
export function Activity({ compact = false }: { compact?: boolean }) {
  const [page, set] = useState(1);
  const [filter, change] = useState('');
  const { data, feedback } = useVault<{ events: EventRow[]; more: boolean; options: Options }>(
    'activity?page=' + page + '&' + filter,
  );
  const [today] = useState(() => new Date());
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const day = (s: string) => new Date(s).toLocaleDateString();
  return (
    <section className={panel}>
      <div className={row}>
        <h2 className="text-lg font-semibold">
          {compact ? 'Recent family activity' : 'Family activity'}
        </h2>
        {compact && (
          <Link to="/activity" className={subtle}>
            View all activity
          </Link>
        )}
      </div>
      {!compact && (
        <form
          className={row}
          onSubmit={(e) => {
            e.preventDefault();
            const params = new URLSearchParams();
            new FormData(e.currentTarget).forEach((v, k) => {
              if (v) params.set(k, String(v));
            });
            change(params.toString());
            set(1);
          }}
        >
          <select name="actor" aria-label="Member" className={control}>
            <option value="">All people</option>
            {data?.options.actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select name="document" aria-label="Document" className={control}>
            <option value="">All documents</option>
            {data?.options.documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
          <select name="action" aria-label="Action" className={control}>
            <option value="">All actions</option>
            {data?.options.actions.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
          <label>
            From <input type="date" name="from" className={control} />
          </label>
          <label>
            To <input type="date" name="to" className={control} />
          </label>
          <button className={button}>Filter</button>
        </form>
      )}
      {feedback}
      {data?.events.length === 0 && <p>No matching activity.</p>}
      {data?.events.slice(0, compact ? 4 : 20).map((r, i) => {
        const key = day(r.date);
        return (
          <div key={r.id}>
            {(!i || key !== day(data.events[i - 1].date)) && (
              <h3 className="font-semibold mb-3">
                {key === today.toLocaleDateString()
                  ? 'Today'
                  : key === yesterday.toLocaleDateString()
                    ? 'Yesterday'
                    : key}
              </h3>
            )}
            <div className="flex items-center gap-3">
              <span className="bg-emerald-50 text-emerald-800 rounded-full p-2">
                {r.actor.slice(0, 2).toUpperCase()}
              </span>
              <div>
                <strong>{r.actor}</strong> · {r.action} {r.title && '· ' + r.title}
                <p className="text-xs text-slate-500">
                  {r.category} · {date(r.date)}
                </p>
              </div>
            </div>
          </div>
        );
      })}
      {!compact && (
        <div className={row}>
          <button disabled={page === 1} className={control} onClick={() => set(page - 1)}>
            Previous
          </button>
          {page}
          <button disabled={!data?.more} className={control} onClick={() => set(page + 1)}>
            Next
          </button>
        </div>
      )}
    </section>
  );
}
