const report = (step, extra = {}) =>
  fetch('/' + import.meta.url.split('?')[1], {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ step, ...extra }),
  });
const frame = document.querySelector('iframe');
const browserDiagnostics = { consoleErrors: [], failedRequests: [] };
const observeBrowser = () => {
  const win = frame.contentWindow;
  if (!win) return;
  win.addEventListener('error', (event) => {
    browserDiagnostics.consoleErrors.push(event.message || 'Browser runtime error');
  });
  win.addEventListener('unhandledrejection', (event) => {
    browserDiagnostics.consoleErrors.push(String(event.reason));
  });
  const fetch = win.fetch.bind(win);
  win.fetch = async (input, options) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = options?.method || 'GET';
    try {
      const response = await fetch(input, options);
      if (!response.ok) {
        browserDiagnostics.failedRequests.push(
          `${method} ${new URL(url, win.location.href).pathname} ${response.status}`,
        );
      }
      return response;
    } catch (error) {
      browserDiagnostics.failedRequests.push(
        `${method} ${new URL(url, win.location.href).pathname} ${error instanceof Error ? error.message : 'network error'}`,
      );
      throw error;
    }
  };
};
frame.addEventListener('load', observeBrowser);
const doc = () => frame.contentDocument;
const select = (s) => doc()?.querySelector(s);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const find = (selector, label) =>
  Array.from(doc()?.querySelectorAll(selector) || []).find(
    (e) => e.getClientRects().length && !e.disabled && e.textContent.trim() === label,
  );
const wait = async (fn, description) => {
  for (let i = 0; i < 120; i++) {
    const value = fn();
    if (value) return value;
    await sleep(80);
  }
  throw Error('No match for ' + description);
};
const contains = (t) => doc()?.body?.innerText.includes(t);
const expectText = (t) => wait(() => contains(t), t);
const button = async (label) => (await wait(() => find('button', label), label)).click();
const field = async (selector, value) => {
  const el = await wait(() => select(selector), selector);
  const win = frame.contentWindow;
  const proto =
    el.tagName === 'SELECT' ? win.HTMLSelectElement.prototype : win.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  el.dispatchEvent(new win.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  await sleep(60);
};
const attach = async (selector, name) => {
  const el = await wait(() => select(selector), selector);
  const win = frame.contentWindow,
    transfer = new win.DataTransfer();
  transfer.items.add(new win.File(['%PDF-1.7\\n' + name], name + '.pdf', { type: 'application/pdf' }));
  el.files = transfer.files;
  el.dispatchEvent(new win.Event('change', { bubbles: true }));
  await sleep(100);
};
const goto = async (path) => {
  await new Promise((resolve) => {
    frame.onload = resolve;
    frame.src = path;
  });
  await wait(() => select('main') || select('input[type=email]'), 'app ' + path);
};
const login = async (name) => {
  await goto('/login');
  await field('input[type=email]', name + '@example.test');
  await field('input[type=password]', 'SyntheticOnly1!');
  await button('Sign In');
  await wait(
    () => frame.contentWindow.location.pathname !== '/login',
    'authenticated navigation after login',
  );
  await expectText('Sign Out');
};
const logout = async () => {
  if (frame.clientWidth < 1024) select('[aria-label="Open navigation menu"]').click();
  await button('Sign Out');
  await expectText('Sign in to your Vault');
};
const checkWidth = async (label) => {
  await sleep(180);
  const main = select('main');
  if (
    !main ||
    main.scrollWidth > main.clientWidth + 1 ||
    doc().documentElement.scrollWidth > frame.clientWidth + 1
  )
    throw Error('Horizontal overflow or missing main at ' + frame.clientWidth + ' on ' + label);
};
try {
  await report('Browser connected');
  await login('owner');
  await goto('/upload');
  await attach('input[type=file]', 'Synthetic-policy');
  const dates = doc().querySelectorAll('input[type=date]');
  await field('input[type=date]', '2025-01-01');
  const win = frame.contentWindow;
  Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(
    dates[1],
    '2040-01-01',
  );
  dates[1].dispatchEvent(new win.Event('input', { bubbles: true }));
  await button('Upload Document');
  await expectText('Version 1');
  const path = frame.contentWindow.location.pathname;
  await report('Owner uploaded synthetic PDF');
  await goto('/upload');
  await attach('input[type=file]', 'Synthetic-policy');
  await button('Upload Document');
  await expectText('Exact duplicate');
  await button('Skip upload');
  await expectText('1 skipped');
  await report('Exact match and skip');
  await goto('/upload');
  const choose = async (selector, files) => {
    const input = await wait(() => select(selector), selector),
      w = frame.contentWindow;
    const dt = new w.DataTransfer();
    files.forEach((f) => dt.items.add(new w.File([f], f.name, { type: f.type })));
    input.files = dt.files;
    input.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(100);
  };
  const batch = new File(['%PDF-1.7\\nBatch'], 'Batch.pdf', { type: 'application/pdf' });
  await choose('input[type=file]', [
    batch,
    new File([batch], 'Renamed.pdf', { type: batch.type }),
    new File(['bad'], 'invalid.txt', { type: 'text/plain' }),
  ]);
  await button('Upload queued files');
  await expectText('Review exact duplicate');
  await button('Skip all matches');
  await expectText('1 completed · 1 failed · 1 skipped');
  await report('Concurrent batch with one invalid file and duplicate');
  await goto('/upload?scan=1');
  const canvas = document.createElement('canvas');
  canvas.width = 500;
  canvas.height = 400;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#233044';
  ctx.fillRect(0, 0, 500, 400);
  ctx.fillStyle = '#ececec';
  ctx.beginPath();
  ctx.moveTo(44, 45);
  ctx.lineTo(453, 24);
  ctx.lineTo(426, 351);
  ctx.lineTo(61, 370);
  ctx.fill();
  ctx.fillStyle = '#343434';
  for (let i = 0; i < 10; i++) ctx.fillRect(105, 100 + i * 20, 90 + (i % 4) * 50, 7);
  const sample = new File([await new Promise((resolve) => canvas.toBlob(resolve))], 'sample.png', {
    type: 'image/png',
  });
  const scanInput = '[aria-label="Import scan images"]';
  await choose(scanInput, [sample]);
  await expectText('Document detected');
  const handle = select('[aria-label^="Corner 1"]');
  handle.dispatchEvent(
    new frame.contentWindow.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
  );
  await button('Rotate right');
  await button('Apply crop');
  await expectText('Edit page 1');
  await choose(scanInput, [sample]);
  await button('Apply crop');
  await expectText('Edit page 2');
  await button('Earlier');
  await button('Generate PDF');
  await button('Add to upload queue');
  await button('Check duplicates');
  await expectText('No match found');
  await button('Upload Document');
  await expectText('Version 1');
  await report('Scanner import, crop, rotation, reorder, PDF, duplicate check and saved version');
  await goto('/family');
  await button('Invite Family Member');
  await field('[role=dialog] input[type=email]', 'recipient@example.test');
  await button('Send Invitation');
  await expectText('In-app invitation created');
  await logout();
  await login('recipient');
  await goto('/family');
  await button('Accept');
  await expectText('Invitation accepted!');
  await logout();
  await login('owner');
  const share = async () => {
    await goto(path);
    await button('Share');
    await wait(() => select('[name=permission]'), 'member');
  };
  await share();
  (await wait(() => find('[role=dialog] button', 'Share'), 'grant')).click();
  await expectText('Access saved');
  await logout();
  await login('recipient');
  await goto('/shared');
  await expectText('Synthetic-policy');
  await goto(path);
  await expectText('view access');
  await expectText('Version 1');
  if (contains('Upload version') || select('summary') || contains('Delete Document'))
    throw Error('Viewer has edit controls');
  await report('Recipient accepted and opened view-only share');
  await logout();
  await login('owner');
  await share();
  await field('[name=permission]', 'edit');
  await button('Update');
  await expectText('Access saved');
  await logout();
  await login('recipient');
  await goto(path);
  await expectText('edit access');
  await attach('input[type=file]', 'Replacement');
  await button('Upload version');
  await expectText('Version 2');
  await logout();
  await login('owner');
  await goto(path);
  await button('Restore');
  await button('Confirm');
  await expectText('Version 3');
  await report('Editor upload and owner version restore');
  await goto('/reminders');
  for (const n of [90, 60, 30, 15, 7, 0]) await expectText('(' + n + ' days notice)');
  await goto('/activity');
  await expectText('Version restored');
  await expectText('Synthetic-policy');
  await report('Six alert intervals and activity feed');
  await goto('/checklist');
  await field('[aria-label="Profile name"]', 'Test parent');
  await field('[aria-label="Relationship"]', 'Father');
  await button('Add profile');
  await button('Apply template');
  await field('[aria-label="Link Aadhaar Card"]', path.split('/').pop());
  await expectText('1/5 complete');
  await goto(path);
  await button('Delete Document');
  await button('Move to bin');
  await wait(() => frame.contentWindow.location.pathname === '/documents', 'soft delete');
  const progress = async (text) => {
    await goto('/checklist');
    (
      await wait(
        () =>
          Array.from(doc().querySelectorAll('button')).find((e) =>
            e.textContent.includes('Test parent'),
          ),
        'profile',
      )
    ).click();
    await expectText(text);
  };
  await progress('0/5 complete');
  await goto('/bin');
  await expectText('Synthetic-policy');
  await button('Restore');
  await button('Confirm');
  await expectText('No matching deleted documents');
  await progress('1/5 complete');
  await report('Checklist link, suspension, bin and recovery');
  for (const width of [1366, 768, 375]) {
    frame.width = width;
    for (const [route, title] of [
      ['/upload', 'Choose files or drop them here'],
      ['/duplicates', 'Duplicate documents'],
      ['/upload?scan=1', 'Open camera'],
      [path, 'Version 3'],
      ['/bin', 'No matching deleted documents'],
      ['/reminders', '90 days notice'],
      ['/activity', 'Document restored'],
      ['/shared', 'Shared by me'],
      ['/settings', 'Security & Sessions'],
      ['/family', 'recipient@example.test'],
      ['/checklist', '1/5 complete'],
    ]) {
      await goto(route);
      await expectText(title);
      await checkWidth(route);
    }
    await report('Layout checks passed at ' + width);
  }
  frame.width = 1366;
  await share();
  await button('Revoke');
  await button('Confirm');
  await expectText('Done');
  await logout();
  await login('recipient');
  await goto(path);
  await expectText('Document not found');
  await report('Revocation enforced', { done: true });
} catch (e) {
  await report('Browser assertion failed', {
    error: e instanceof Error ? e.message : String(e),
    currentUrl: frame.contentWindow?.location.href,
    title: doc()?.title,
    pageText: doc()?.body?.innerText.slice(0, 1200),
    consoleErrors: browserDiagnostics.consoleErrors.slice(-20),
    failedRequests: browserDiagnostics.failedRequests.slice(-20),
  });
}
