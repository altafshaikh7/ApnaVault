import { Link } from 'react-router-dom';
import { apiClient } from '../services/apiClient.js';
import { button, control, date, fields, panel, row, size, subtle, useVault } from './vaultUI.js';
import { listDocuments } from '../services/documentApi.js';

type Data = {
  used: number;
  quota: number;
  emailReady: boolean;
  emailAlerts: boolean;
  appAlerts: boolean;
  intervals: number[];
  sessions: { id: string; current: boolean; agent: string; created: string }[];
};
async function exportIndex() {
  const docs = (await listDocuments()).concat(await listDocuments({ isArchived: true }));
  const escape = (s: string) => '"' + s.replace(/^[\s]*[=+@-]/, "'$&").replaceAll('"', '""') + '"';
  const csv = [
    'Title,Category,Filename,Size,Expiry,Archived',
    ...docs.map((d) =>
      [d.title, d.category, d.fileName, String(d.fileSize), d.expiryDate || '', String(d.isArchived)]
        .map(escape)
        .join(','),
    ),
  ].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'ApnaVault.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
export function Account({ tab }: { tab: string }) {
  const { data, feedback, run, busy, ask } = useVault<Data>('account');
  const revoke = (id: string) =>
    ask(
      'Sign out ' +
        (id === 'all' ? 'all devices' : id === 'others' ? 'other devices' : 'this session') +
        '?',
      async () => {
        await apiClient.delete('/vault/sessions/' + id);
        if (id === 'all') window.location.assign('/login');
      },
    );
  return (
    <section className={panel}>
      {feedback}
      {data &&
        (tab === 'security' ? (
          <>
            <h2 className="font-bold">Change password</h2>
            <form
              className={row}
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const { current, password, confirm } = fields(form);
                void run(async () => {
                  if (password !== confirm) throw new Error('Passwords do not match');
                  await apiClient.put('/vault/password', { current, password });
                  form.reset();
                }, 'Password changed. Other devices signed out.');
              }}
            >
              <input
                className={control}
                type="password"
                name="current"
                autoComplete="current-password"
                required
                placeholder="Current password"
                aria-label="Current password"
              />
              <input
                className={control}
                type="password"
                name="password"
                autoComplete="new-password"
                required
                placeholder="New password"
                aria-label="New password"
              />
              <input
                className={control}
                type="password"
                name="confirm"
                autoComplete="new-password"
                required
                placeholder="Confirm password"
                aria-label="Confirm password"
              />
              <button className={button} disabled={busy}>
                Change password
              </button>
              <p>Use at least eight characters including uppercase, lowercase, a number and a symbol.</p>
            </form>
            <h2 className="font-bold">Active sessions</h2>
            {data.sessions.map((s) => (
              <div key={s.id} className="border-t border-slate-200 pt-3 break-all">
                {s.agent || 'Browser'} · {date(s.created)} ·{' '}
                {s.current ? (
                  'This device'
                ) : (
                  <button className={subtle} onClick={() => revoke(s.id)}>
                    Sign out
                  </button>
                )}
              </div>
            ))}
            <div className={row}>
              <button className={control} onClick={() => revoke('others')}>
                Sign out others
              </button>
              <button className={control} onClick={() => revoke('all')}>
                Sign out everywhere
              </button>
            </div>
          </>
        ) : tab === 'notifications' ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const b = fields(e.currentTarget);
              const intervals = String(b.intervals)
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .map(Number);
              void run(() =>
                apiClient.put('/vault/preferences', {
                  emailAlerts: !!b.emailAlerts,
                  appAlerts: !!b.appAlerts,
                  intervals,
                }),
              );
            }}
          >
            <h2 className="font-bold">Expiry alerts</h2>
            <label className="block">
              <input type="checkbox" name="appAlerts" defaultChecked={data.appAlerts} /> In-app alerts
            </label>
            <label className="block">
              <input
                type="checkbox"
                name="emailAlerts"
                disabled={!data.emailReady}
                defaultChecked={data.emailAlerts}
              />{' '}
              Email alerts
            </label>
            {!data.emailReady && <p>Email requires a verified address and configured Resend account.</p>}
            <label className="block">
              Days before expiry (0 for expiry day, up to 365){' '}
              <input name="intervals" className={control} defaultValue={data.intervals.join(', ')} />
            </label>
            <button disabled={busy} className={button}>
              Save preferences
            </button>
          </form>
        ) : (
          <>
            <h2 className="font-bold">Private storage</h2>
            <p>
              {size(data.used)} of {size(data.quota)} including versions and deleted files
            </p>
            <progress
              aria-label="Used storage"
              className="w-full accent-emerald-700"
              value={data.used}
              max={data.quota}
            />
            <div className={row}>
              <button className={button} onClick={() => run(exportIndex, 'Export prepared')}>
                Export active and archived metadata (CSV)
              </button>
              <Link className={subtle} to="/checklist">
                Printable checklist
              </Link>
            </div>
          </>
        ))}
    </section>
  );
}
