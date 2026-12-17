import sharp from 'sharp';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

export async function exercise(origin, scratch) {
  const outDir = path.join(scratch, 'services');
  await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    build: {
      outDir,
      lib: {
        entry: {
          pdf: 'client/src/scanner/pdf.ts',
          apiClient: 'client/src/services/apiClient.ts',
          documentApi: 'client/src/services/documentApi.ts',
          notificationApi: 'client/src/services/notificationApi.ts',
        },
        formats: ['es'],
        fileName: (_, key) => key + '.mjs',
      },
    },
  });
  const load = (name) => import(pathToFileURL(path.join(outDir, name + '.mjs')).href);
  const { apiClient: api } = await load('apiClient');
  const docs = await load('documentApi');
  const notifications = await load('notificationApi');
  const realFetch = globalThis.fetch;
  const cookies = new Map();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input, origin);
    assert.equal(url.origin, origin);
    const response = await realFetch(url, {
      ...options,
      headers: {
        ...options.headers,
        Origin: origin,
        Cookie: [...cookies.entries()].map(([k, v]) => k + '=' + v).join('; '),
      },
    });
    for (const header of response.headers.getSetCookie()) {
      const [name, value] = header.split(';')[0].split('=');
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    return response;
  };
  try {
    const get = async (path) => (await api.get(path)).data;
    const login = async (name) => {
      const { csrfToken } = await get('/auth/csrf-token');
      api.setCsrfToken(csrfToken);
      const { data } = await api.post('/auth/login', {
        email: name + '@example.test',
        password: 'SyntheticOnly1!',
      });
      assert.equal(data.user.isEmailVerified, true);
    };
    const switchTo = async (name) => {
      await api.post('/auth/logout');
      await assert.rejects(get('/auth/me'), /Authentication required/);
      await login(name);
    };
    await login('owner');
    const file = (name) => new File(['%PDF-1.7\n' + name], name + '.pdf', { type: 'application/pdf' });
    const { id } = await docs.uploadDocument({
      file: file('first'),
      title: 'Synthetic-policy',
      description: 'Test',
      category: 'insurance',
      tags: ['qa'],
      issueDate: '2025-01-01',
      expiryDate: '2040-01-01',
    });
    const inv = (await api.post('/invitations', { email: 'recipient@example.test', role: 'member' }))
      .data.invitation;
    const { workspaceId } = inv;
    await switchTo('recipient');
    const recipient = (await get('/auth/me')).user._id;
    assert.equal((await get('/invitations/mine')).invitations[0].id, inv.id);
    await api.patch('/invitations/' + inv.id + '/respond', { action: 'accept' });
    await assert.rejects(docs.getDocument(id), /not found/i);
    await switchTo('owner');
    const share = (permission) => api.put('/vault/share/' + id, { recipient, workspaceId, permission });
    await share('view');
    await switchTo('recipient');
    assert.equal((await docs.getDocument(id)).level, 'view');
    assert.equal((await get('/vault/shared'))[0].permission, 'view');
    assert.ok((await notifications.getUnreadNotificationCount()) > 0);
    await notifications.markAllNotificationsAsRead();
    assert.equal(await notifications.getUnreadNotificationCount(), 0);
    const replace = () => {
      const body = new FormData();
      body.set('file', file('second'));
      return api.post('/vault/versions/' + id, body);
    };
    await assert.rejects(replace(), /insufficient/i);
    const download = await docs.getDocumentDownloadUrl(id);
    assert.equal(await (await fetch(download)).text(), await file('first').text());
    console.log(
      'PASS login, invite, private metadata denial, viewer download, write denial, notifications',
    );
    await switchTo('owner');
    await share('edit');
    await switchTo('recipient');
    await replace();
    await switchTo('owner');
    await api.post('/vault/versions/' + id + '/1', { action: 'restore' });
    assert.equal((await get('/vault/versions/' + id)).length, 3);
    assert.equal(
      (await get('/vault/activity')).events.some((e) => e.action === 'Version restored'),
      true,
    );
    const days = async () => (await get('/reminders')).reminders.map((r) => r.daysBefore);
    assert.deepEqual(await days(), [90, 60, 30, 15, 7, 0]);
    const change = async (body) => (await api.post('/vault/checklist', body)).data;
    const p = await change({
      action: 'create',
      workspaceId,
      name: 'QA profile',
      relationship: 'Father',
    });
    await change({ action: 'template', id: p.id, category: 'Identity' });
    const item = async () => (await get('/vault/checklist')).profiles[0].items[0];
    await change({ action: 'item', id: p.id, item: (await item()).id, document: id });
    assert.equal((await item()).status, 'Uploaded');
    await docs.deleteDocument(id);
    assert.equal((await docs.listDocuments()).length, 0);
    assert.equal((await get('/vault/bin'))[0].id, id);
    assert.deepEqual(await days(), []);
    assert.equal((await item()).status, 'Missing');
    await api.post('/vault/bin/' + id, { action: 'restore' });
    assert.equal((await item()).status, 'Uploaded');
    assert.equal((await days()).length, 6);
    const { pdf } = await load('pdf');
    const jpg = await sharp(
      Buffer.from(
        '<svg width="240" height="300"><rect width="240" height="300" fill="white"/><path d="M10 24h200M10 60h100M10 100h140M10 160h60M10 210h180M10 245h90" stroke="black" stroke-width="14"/></svg>',
      ),
    )
      .jpeg()
      .toBuffer();
    const page = { image: new Blob([jpg], { type: 'image/jpeg' }), width: 240, height: 300 };
    const scan = pdf([page, page], 'Letter');
    const form = (blob, name) => {
      const data = new FormData();
      data.set('file', blob, name);
      return data;
    };
    const before = (await docs.getDocumentStats()).storageUsedBytes;
    const payload = form(scan, 'scan.pdf');
    payload.set('title', 'Test scan');
    payload.set('category', 'education');
    payload.set('requestKey', crypto.randomUUID());
    const scanned = (await api.post('/documents', payload)).data.document;
    assert.equal((await api.post('/documents', payload)).data.document.id, scanned.id);
    const match = async () => (await api.post('/documents/check', form(scan, 'renamed.pdf'))).data;
    assert.equal((await match()).kind, 'Exact duplicate');
    assert.equal((await docs.getDocumentStats()).storageUsedBytes, before + scan.size);
    for (const url of [
      (await docs.getDocumentPreview(scanned.id)).url,
      await docs.getDocumentDownloadUrl(scanned.id),
    ]) {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.arrayBuffer(), await scan.arrayBuffer());
    }
    const variant = form(page.image, 'page.jpg');
    const near = (await api.post('/documents/check', variant)).data;
    assert.equal(near.existing.id, scanned.id);
    assert.equal(near.bits, 0);
    assert.equal(near.kind, 'Possible duplicate');
    variant.set('requestKey', crypto.randomUUID());
    await api.post('/vault/versions/' + scanned.id, variant);
    assert.equal((await get('/vault/versions/' + scanned.id)).length, 2);
    assert.equal((await docs.getDocumentStats()).storageUsedBytes, before + scan.size + jpg.length);
    console.log(
      'PASS scan PDF creation, replay, exact check, preview/download bytes, JPEG match, version and quota',
    );
    await share('revoke');
    await switchTo('recipient');
    assert.equal((await match()).kind, 'Unique document');
    await assert.rejects(docs.getDocumentDownloadUrl(scanned.id), /not found/i);
    await assert.rejects(docs.getDocumentDownloadUrl(id), /not found/i);
    assert.deepEqual(await get('/vault/shared'), []);
    assert.deepEqual((await get('/vault/activity?document=' + id)).events, []);
    console.log(
      'PASS edit, restore version, activity, scheduled alerts, checklist, bin, recovery, revocation',
    );
  } finally {
    globalThis.fetch = realFetch;
  }
}
