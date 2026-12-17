import { progress } from '../services/completion.js';
import { Page } from './VaultPage.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../services/apiClient.js';
import { uploadDocument } from '../services/documentApi.js';
import { button, control, subtle, panel, row, useVault, fields } from './vaultUI.js';

type Item = { id: string; label: string; category: string; status: string; document?: string };
type Profile = { id: string; name: string; relationship: string; workspaceId: string; items: Item[] };
type Data = {
  profiles: Profile[];
  groups: { _id: string; name: string }[];
  templates: string[];
  documents: { id: string; title: string }[];
};
function person(p?: Profile) {
  return (
    <>
      <input
        name="name"
        aria-label="Profile name"
        required
        placeholder="Name"
        maxLength={80}
        className={control}
        defaultValue={p?.name}
      />
      <select
        aria-label="Relationship"
        name="relationship"
        className={control}
        defaultValue={p?.relationship}
      >
        {[
          'Self',
          'Father',
          'Mother',
          'Spouse',
          'Brother',
          'Sister',
          'Son',
          'Daughter',
          'Grandfather',
          'Grandmother',
          'Other',
        ].map((r) => (
          <option key={r}>{r}</option>
        ))}
      </select>
    </>
  );
}
export function Checklist() {
  const { data, feedback, busy, run, ask } = useVault<Data>('checklist');
  const [id, open] = useState('');
  const [category, filter] = useState('');
  const [status, choose] = useState('');
  const p = data?.profiles.find((v) => v.id === id);
  const categories = [...new Set(p?.items.map((i) => i.category))];
  const visible = p?.items.filter(
    (i) => (!category || category === i.category) && (!status || status === i.status),
  );
  const save = async (body: object) => {
    const result = await apiClient.post<{ data: { id: string } }>('/vault/checklist', { id, ...body });
    open(result.data.id);
  };
  return (
    <Page title="Family checklist">
      <p>
        Profiles are private to you. Creating one does not create an account. Templates are optional.
        Expired records count as incomplete.
      </p>
      {feedback}
      {data && !data.groups.length && (
        <Link className={subtle} to="/family">
          Open Family Workspace to get started
        </Link>
      )}
      {!!data?.groups.length && (
        <form
          className={row}
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const b = fields(form);
            void run(async () => {
              await save({ ...b, action: 'create' });
              form.reset();
              filter('');
              choose('');
            });
          }}
        >
          {person()}
          <select name="workspaceId" aria-label="Family" className={control}>
            {data.groups.map((g) => (
              <option key={g._id} value={g._id}>
                {g.name}
              </option>
            ))}
          </select>
          <button disabled={busy} className={button}>
            Add profile
          </button>
        </form>
      )}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data?.profiles.map((v) => {
          const s = progress(v.items);
          return (
            <button
              key={v.id}
              className={panel + ' text-left ' + (id === v.id ? 'ring-2 ring-emerald-600' : '')}
              onClick={() => {
                open(v.id);
                filter('');
                choose('');
              }}
            >
              <strong>
                {v.name.slice(0, 2).toUpperCase()} · {v.name} · {v.relationship}
              </strong>
              <p>{data.groups.find((g) => g._id === v.workspaceId)?.name}</p>
              {s.percent === null ? (
                <p>No applicable items</p>
              ) : (
                <>
                  <p>
                    {s.done}/{s.total} complete · {s.percent}%
                  </p>
                  <progress
                    aria-label="Completion"
                    className="w-full accent-emerald-700"
                    value={s.done}
                    max={s.total}
                  />
                </>
              )}
              <p>
                {s.missing} missing · {s.soon} expiring · {s.expired} expired
              </p>
            </button>
          );
        })}
      </div>
      {p && data && (
        <section key={p.id} className={panel}>
          <h2 className="font-bold text-lg">{p.name}</h2>
          <details>
            <summary className={subtle}>Edit profile</summary>
            <form
              className={row}
              onSubmit={(e) => {
                e.preventDefault();
                const b = fields(e.currentTarget);
                void run(() => save({ action: 'rename', ...b }));
              }}
            >
              {person(p)}
              <button className={button}>Save</button>
            </form>
          </details>
          <form
            className={row}
            onSubmit={(e) => {
              e.preventDefault();
              const b = fields(e.currentTarget);
              void run(() => save({ action: 'template', ...b }));
            }}
          >
            <select name="category" aria-label="Template" className={control}>
              {data.templates.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <button disabled={busy} className={button}>
              Apply template
            </button>
          </form>
          <form
            className={row}
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const b = fields(form);
              void run(async () => {
                await save({ action: 'add', ...b });
                form.reset();
              });
            }}
          >
            <input
              name="category"
              aria-label="Category"
              placeholder="Category"
              className={control}
              required
            />
            <input
              name="label"
              placeholder="Document name"
              aria-label="Document name"
              required
              className={control}
            />
            <button className={button}>Add item</button>
          </form>
          <div className={row}>
            <select
              aria-label="Filter category"
              value={category}
              onChange={(e) => filter(e.target.value)}
              className={control}
            >
              <option value="">All categories</option>
              {categories.map((c) => {
                const s = progress(p.items.filter((i) => i.category === c));
                return (
                  <option value={c} key={c}>
                    {c} ({s.done}/{s.total})
                  </option>
                );
              })}
            </select>
            <select
              className={control}
              aria-label="Filter status"
              value={status}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">All statuses</option>
              {['Missing', 'Uploaded', 'Expiring soon', 'Expired', 'Not applicable'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button className={subtle} onClick={() => window.print()}>
              Print checklist
            </button>
          </div>
          {!visible?.length && <p>No matching items. Apply a template or add your own.</p>}
          {visible?.map((i) => {
            const update = (changes: object) => save({ action: 'item', item: i.id, ...changes });
            return (
              <div key={i.id} className="border-t border-slate-200 pt-4 space-y-2">
                <strong>{i.label}</strong> · {i.category} · {i.status}
                <div className={row}>
                  {i.document && (
                    <Link className={subtle} to={'/documents/' + i.document}>
                      Open
                    </Link>
                  )}
                  <select
                    disabled={busy}
                    className={control}
                    aria-label={'Link ' + i.label}
                    value={i.document || ''}
                    onChange={(e) => {
                      const document = e.target.value || null;
                      void run(() => update({ document }));
                    }}
                  >
                    <option value="">No document linked</option>
                    {data.documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                  <label className={subtle}>
                    Upload{' '}
                    <input
                      type="file"
                      disabled={busy}
                      className="max-w-full text-xs"
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        e.target.value = '';
                        void run(async () => {
                          const doc = await uploadDocument({
                            file,
                            title: i.label,
                            category: 'other',
                            description: '',
                            tags: [],
                            issueDate: '',
                            expiryDate: '',
                          });
                          try {
                            await update({ document: doc.id });
                          } catch {
                            throw new Error('Uploaded to Documents. Reload and link the file manually.');
                          }
                        });
                      }}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={i.status === 'Not applicable'}
                      onChange={() => run(() => update({ na: i.status !== 'Not applicable' }))}
                    />{' '}
                    Not applicable
                  </label>
                  <button
                    className="text-red-700"
                    onClick={() =>
                      ask('Remove checklist item and keep the file?', () => update({ remove: true }))
                    }
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </Page>
  );
}
