// Disposable integration runner. No developer database, mail provider or real files.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import express from 'express';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';

const browser = [
  process.env.BROWSER_BIN,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find((x) => x && existsSync(x));
const contracts = process.argv.includes('--contracts');
if (!contracts && !browser && process.env.VAULT_EXTERNAL_BROWSER !== '1')
  throw Error('Set BROWSER_BIN to an installed Chrome or Chromium executable');
const site = express(),
  server = createServer(site);
const scratch = mkdtempSync(path.join(tmpdir(), 'vault-browser-'));
const dist = path.join(scratch, 'client');
process.env.VITE_API_URL = '/api/v1';
await build({
  root: path.resolve('client'),
  envFile: false,
  logLevel: 'error',
  build: { outDir: dist },
});
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
let child, timer;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, {
    NODE_ENV: 'test',
    CLIENT_URL: origin,
    FRONTEND_URL: origin,
    MONGODB_URI: db.getUri(),
    SESSION_SECRET: randomUUID(),
    EMAIL_PROVIDER: 'none',
    RESEND_API_KEY: '',
    SUPABASE_URL: 'https://example.invalid',
    SUPABASE_SERVICE_ROLE_KEY:
      'test.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.test',
  });
  const { app } = await import('../server/dist/app.js');
  const { getSupabaseClient } = await import('../server/dist/config/supabase.js');
  const { AuthService } = await import('../server/dist/services/authService.js');
  const { User } = await import('../server/dist/models/User.js');
  const { Session } = await import('../server/dist/models/Session.js');
  const { Reminder } = await import('../server/dist/models/Reminder.js');
  const { DocumentModel } = await import('../server/dist/models/Document.js');
  const objects = new Map();
  Object.defineProperty(getSupabaseClient(), 'storage', {
    value: {
      getBucket: async () => ({ data: { public: false } }),
      from: () => ({
        upload: async (k, v) => {
          objects.set(k, v);
          return { error: null };
        },
        createSignedUrl: async (k) => ({ data: { signedUrl: origin + '/synthetic/' + k } }),
        exists: async (k) => ({ data: objects.has(k) }),
        remove: async (keys) => {
          keys.forEach((k) => objects.delete(k));
          return { error: null };
        },
      }),
    },
  });
  await mongoose.connect(db.getUri());
  for (const name of ['Owner', 'Recipient']) {
    const { user } = await AuthService.register({
      name,
      email: name.toLowerCase() + '@example.test',
      password: 'SyntheticOnly1!',
    });
    await User.updateOne({ _id: user.id }, { isEmailVerified: true });
  }
  await Session.updateMany({}, { isValid: false });
  site.use('/synthetic/:key', (req, res) =>
    res.type('application/pdf').send(objects.get(req.params.key)),
  );
  site.use((req, res, next) => (req.path.startsWith('/api/') ? app(req, res) : next()));
  site.use(express.static(dist));
  const nonce = randomUUID();
  if (contracts) {
    const { exercise } = await import('./contracts.mjs');
    await exercise(origin, scratch);
  } else {
    const result = new Promise((resolve, reject) => {
      site.post('/' + nonce, express.json(), (req, res) => {
        res.end();
        console.log(req.body.step);
        if (req.body.error) {
          console.error('Browser failure diagnostics', JSON.stringify(req.body));
          reject(Error(req.body.error));
        }
        if (req.body.done) resolve();
      });
      timer = setTimeout(
        () => reject(Error('Browser test timed out')),
        process.env.VAULT_EXTERNAL_BROWSER === '1' ? 360000 : 120000,
      );
    });
    site.get('/suite', (_, res) =>
      res.send(
        '<!doctype html><iframe width="1366" height="900"></iframe><script type="module" src="/runner.js?' +
          nonce +
          '"></script>',
      ),
    );
    site.get('/runner.js', (_, res) => res.sendFile(path.resolve('tests/runner.js')));
    site.get('*', (_, res) => res.sendFile(path.join(dist, 'index.html')));
    console.log(
      'Isolated HTTP ready',
      origin + '/suite',
      (await fetch(origin + '/api/v1/auth/csrf-token')).status,
    );
    if (process.env.VAULT_EXTERNAL_BROWSER === '1') await result;
    else {
      child = spawn(
        browser,
        [
          '--headless=new',
          '--noerrdialogs',
          '--disable-extensions',
          '--disable-breakpad',
          '--disable-gpu',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-background-networking',
          '--user-data-dir=' + path.join(scratch, 'profile'),
          origin + '/suite',
        ],
        { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
      );
      child.stderr.on('data', (chunk) => {
        if (process.env.BROWSER_DIAGNOSTICS === '1') console.log(chunk.toString().slice(0, 280));
      });
      await Promise.race([
        result,
        once(child, 'exit').then(([code]) => {
          throw Error('Browser exited ' + code);
        }),
      ]);
    }
  }
  const doc = await DocumentModel.findOne({ title: 'Synthetic-policy' });
  if (
    !doc ||
    doc.versions.length !== 3 ||
    doc.isDeleted ||
    objects.size !== 4 ||
    (await Reminder.countDocuments({ documentId: doc.id, status: 'active' })) !== 6
  )
    throw Error('Unexpected persisted state');
  if (contracts && (await DocumentModel.countDocuments()) !== 2) throw Error('Incorrect document count');
  if (!contracts) {
    const scan = await DocumentModel.findOne({ title: /^Scan-/ });
    if (
      !scan ||
      scan.versions.length !== 1 ||
      !scan.visual.length ||
      !objects.get(scan.storageKey)?.toString('latin1').includes('/Count 2')
    )
      throw Error('Missing two-page scan or visual signature');
    if ((await DocumentModel.countDocuments()) !== 3) throw Error('Unexpected duplicate record');
  }
  if ((await Session.countDocuments({ isValid: true })) !== 1) throw Error('Stale session');
  console.log('PASS persisted history, storage double, reminder jobs and session revocation');
} finally {
  clearTimeout(timer);
  child?.kill();
  server.closeAllConnections();
  server.close();
  await mongoose.disconnect();
  await db.stop();
}
