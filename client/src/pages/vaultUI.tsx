import { useEffect, useState } from 'react';
import { apiClient } from '../services/apiClient.js';
import { notifyNotificationsChanged } from '../services/notificationApi.js';
import { Modal } from '../components/common/Modal.js';

export const control =
  'border border-slate-300 rounded-lg bg-white px-3 py-2 text-sm max-w-full min-w-0';
export const button =
  'rounded-lg bg-slate-900 text-white px-3 py-2 text-xs font-semibold hover:bg-slate-700 disabled:opacity-50';
export const subtle = 'text-sm font-semibold text-emerald-800 hover:underline';
export const row = 'flex flex-wrap gap-3 items-center';
export const panel =
  'bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4 text-sm text-slate-700 break-words';
export const date = (value: string) => new Date(value).toLocaleString();
export const size = (bytes: number) => (bytes / 1048576).toFixed(2) + ' MiB';
export const get = async <T,>(path: string, signal?: AbortSignal) =>
  (await apiClient.get<{ data: T }>('/vault/' + path, { signal })).data;
export const fields = (form: HTMLFormElement) => Object.fromEntries(new FormData(form));
export function useVault<T>(path: string) {
  const [result, setResult] = useState<{ path: string; data: T }>();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  const [confirm, setConfirm] = useState<{ label: string; action: () => Promise<unknown> }>();
  useEffect(() => {
    const abort = new AbortController();
    get<T>(path, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted) {
          setResult({ path, data });
          setError('');
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) {
          setResult(undefined);
          setError(e.message);
        }
      });
    return () => abort.abort();
  }, [path, revision]);
  async function run(action: () => Promise<unknown>, notice = 'Saved') {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(notice);
      notifyNotificationsChanged();
      reload((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes');
    } finally {
      setBusy(false);
    }
  }
  const data = result?.path === path ? result.data : undefined;
  return {
    data,
    busy,
    run,
    ask: (label: string, action: () => Promise<unknown>) => setConfirm({ label, action }),
    feedback: (
      <>
        {error ? (
          <div role="alert" className="text-red-700">
            {error}{' '}
            <button className={subtle} onClick={() => reload((n) => n + 1)}>
              Reload
            </button>
          </div>
        ) : (
          <div role="status" className="text-xs text-emerald-800">
            {busy ? 'Saving…' : !data ? 'Loading…' : message}
          </div>
        )}
        {confirm && (
          <Modal isOpen title="Confirm action" onClose={() => setConfirm(undefined)}>
            <p className="mb-5">{confirm.label}</p>
            <div className={row}>
              <button autoFocus className={control} onClick={() => setConfirm(undefined)}>
                Cancel
              </button>
              <button
                className={button}
                onClick={() => {
                  void run(confirm.action, 'Done');
                  setConfirm(undefined);
                }}
              >
                Confirm
              </button>
            </div>
          </Modal>
        )}
      </>
    ),
  };
}
