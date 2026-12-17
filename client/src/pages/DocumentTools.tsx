import { useState,useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiClient } from '../services/apiClient.js';
import { DOCUMENT_CATEGORIES, type DocumentItem } from '../types/document.js';
import { Modal } from '../components/common/Modal.js';
import { button, control, subtle, panel, row, date, size, useVault, fields } from './vaultUI.js';
import type { Grant } from './VaultPages.js';

type Member = { id: string; name: string; email: string; workspaceId: string; family: string };
function Share({ doc, close }: { doc: DocumentItem; close: () => void }) {
  const path = 'share/' + doc.id;
  const { data, feedback, busy, run, ask } = useVault<{ shares: Grant[]; members: Member[] }>(path);
  return (
    <Modal title="Share document" description={doc.title} isOpen onClose={close}>
      <div className="space-y-4 text-sm">
        {feedback}
        <p>Only verified family members appear here. Editors can change details and upload versions.</p>
        {data?.members.length === 0 && <p>No eligible members. Invite someone from Family Workspace.</p>}
        {data?.members.map((m) => {
          const grant = data.shares.find((g) => g.recipient === m.id && g.workspaceId === m.workspaceId);
          const update = (permission: unknown) =>
            apiClient.put('/vault/' + path, { recipient: m.id, workspaceId: m.workspaceId, permission });
          return (
            <form
              key={m.id + m.workspaceId + (grant?.permission || '')}
              className={row}
              onSubmit={(e) => {
                e.preventDefault();
                const choice = fields(e.currentTarget).permission;
                void run(() => update(choice), 'Access saved');
              }}
            >
              <div className="w-full break-all">
                <strong>{m.name}</strong> · {m.email} · {m.family} · {grant?.permission || 'Private'}
              </div>
              <select
                aria-label={'Access for ' + m.name}
                className={control}
                name="permission"
                defaultValue={grant?.permission}
              >
                <option value="view">View</option>
                <option value="edit">Edit</option>
              </select>
              <button className={button} disabled={busy}>
                {grant ? 'Update' : 'Share'}
              </button>
              {grant && (
                <button
                  type="button"
                  className="text-red-700"
                  onClick={() => ask('Revoke access for ' + m.name + '?', () => update('revoke'))}
                >
                  Revoke
                </button>
              )}
            </form>
          );
        })}
      </div>
    </Modal>
  );
}
type Version = {
  number: number;
  name: string;
  size: number;
  by: string;
  created: string;
  notes?: string;
};
export function DocumentTools({ doc, refresh }: { doc: DocumentItem; refresh: () => Promise<void> }) {
  const [params, set] = useSearchParams();
  const owner = doc.level === 'owner';
  const key=useRef<string>('');
  const path = 'versions/' + doc.id;
  const { data, busy, feedback, run, ask } = useVault<Version[]>(path);
  const [preview, show] = useState('');
  const edit = owner || doc.level === 'edit';
  return (
    <section className={panel}>
      <div className={row}>
        <h2 className="font-bold text-base">Version history</h2>
        {owner && (
          <button className={button} onClick={() => set({ share: '1' })}>
            Share
          </button>
        )}
        {owner && params.has('share') && <Share doc={doc} close={() => set({}, { replace: true })} />}
      </div>
      {feedback}
      {edit && (
        <>
          <details>
            <summary className={subtle}>Edit details</summary>
            <form
              key={doc.updatedAt}
              className="grid gap-3 sm:grid-cols-2 mt-4"
              onSubmit={(e) => {
                e.preventDefault();
                const b = fields(e.currentTarget);
                void run(async () => {
                  await apiClient.patch('/vault/metadata/' + doc.id, {
                    ...b,
                    tags: String(b.tags)
                      .split(',')
                      .map((t) => t.trim())
                      .filter(Boolean),
                    ...(owner ? { isArchived: !!b.isArchived } : {}),
                  });
                  await refresh();
                });
              }}
            >
              <label>
                Title <input required className={control} name="title" defaultValue={doc.title} />
              </label>
              <label>
                Category{' '}
                <select name="category" className={control} defaultValue={doc.category}>
                  {DOCUMENT_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Description{' '}
                <textarea className={control} name="description" defaultValue={doc.description} />
              </label>
              <label>
                Tags (comma separated){' '}
                <input className={control} name="tags" defaultValue={doc.tags.join(', ')} />
              </label>
              <label>
                Issue date{' '}
                <input
                  type="date"
                  className={control}
                  name="issueDate"
                  defaultValue={doc.issueDate?.slice(0, 10)}
                />
              </label>
              <label>
                Expiry date{' '}
                <input
                  type="date"
                  className={control}
                  name="expiryDate"
                  defaultValue={doc.expiryDate?.slice(0, 10)}
                />
              </label>
              {owner && (
                <label>
                  <input type="checkbox" name="isArchived" defaultChecked={doc.isArchived} /> Archived
                </label>
              )}
              <button className={button} disabled={busy}>
                Save details
              </button>
            </form>
          </details>
          <form
            className={row}
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const body = new FormData(form);
              key.current||=crypto.randomUUID();
              body.set('requestKey',key.current);
              if (!body.get('expiryDate')) body.delete('expiryDate');
              void run(async () => {
                await apiClient.post('/vault/' + path, body);
                key.current='';
                form.reset();
                await refresh();
              }, 'New version saved');
            }}
          >
            <input
              aria-label="Replacement file" onChange={()=>{key.current=""}}
              className={control}
              type="file"
              name="file"
              accept=".pdf,.jpg,.jpeg,.png"
              required
            />
            <input
              aria-label="Notes"
              placeholder="Version notes"
              className={control}
              name="notes"
              maxLength={500}
            />
            <label>
              New expiry <input className={control} type="date" name="expiryDate" />
            </label>
            <button disabled={busy} className={button}>
              Upload version
            </button>
          </form>
        </>
      )}
      {data?.map((v, i) => {
        const act = async (action: string) => {
          const result = await apiClient.post<{ data: { url: string } }>(
            '/vault/' + path + '/' + v.number,
            { action },
          );
          if (action === 'restore') await refresh();
          else if (action === 'preview') show(result.data.url);
          else {
            const response = await fetch(result.data.url);
            if (!response.ok) throw new Error('Download unavailable');
            const a = document.createElement('a');
            a.href = URL.createObjectURL(await response.blob());
            a.download = v.name;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 60000);
          }
        };
        return (
          <div key={v.number} className="border-t border-slate-200 pt-3 space-y-2">
            <strong>
              Version {v.number}
              {i === 0 ? ' · Current' : ''}
            </strong>{' '}
            · {v.name} · {size(v.size)}
            <p>
              {v.by} · {date(v.created)} {v.notes}
            </p>
            <div className={row}>
              {['preview', 'download'].map((a) => (
                <button
                  key={a}
                  className={subtle + ' capitalize'}
                  disabled={busy}
                  onClick={() => run(() => act(a), '')}
                >
                  {a}
                </button>
              ))}
              {owner && i > 0 && (
                <button
                  className={subtle}
                  onClick={() =>
                    ask('Create a new version from version ' + v.number + '?', () => act('restore'))
                  }
                >
                  Restore
                </button>
              )}
            </div>
          </div>
        );
      })}
      {preview && (
        <Modal title="Version preview" isOpen onClose={() => show('')} maxWidth="xl">
          <iframe
            title="Historical file"
            className="w-full h-[60vh]"
            referrerPolicy="no-referrer"
            src={preview}
          />
        </Modal>
      )}
    </section>
  );
}
