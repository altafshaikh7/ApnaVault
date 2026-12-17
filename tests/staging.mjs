// Standalone rehearsal of the compiled CLI, using a new MongoDB replica set each time.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Types, mongo } from 'mongoose';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
const stage = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const uri = stage.getUri('vault_stage');
const client = new mongo.MongoClient(uri);
try {
  await client.connect();
  const db = client.db();
  const id = () => new Types.ObjectId();
  const ownerId = id(),
    workspaceId = id(),
    folderId = id(),
    createdAt = new Date('2024-01-01'),
    deletedAt = new Date();
  const active = {
    _id: id(),
    ownerId,
    folderId,
    createdAt,
    updatedAt: createdAt,
    storageKey: 'original',
    isPersonal: true,
    title: 'Stage sample',
    category: 'identity',
    originalFileName: 'sample.pdf',
    mimeType: 'application/pdf',
    fileSize: 40,
    expiryDate: new Date('2040-01-01'),
  };
  const bin = {
    ...active,
    _id: id(),
    storageKey: 'recoverable',
    isDeleted: true,
    deletedAt,
    deletedBy: ownerId,
    purgeAt: deletedAt,
  };
  const legacy = { ...active, _id: id(), storageKey: 'pending-review', isDeleted: true, deletedAt };
  const fixtures = {
    users: [
      {
        _id: ownerId,
        name: 'Stage',
        email: 'owner@example.test',
        storageUsedBytes: 120,
        isDeleted: false,
      },
    ],
    documents: [active, bin, legacy],
    folders: [
      { _id: folderId, name: 'Records', ownerId, workspaceId, isDeleted: false, parentId: null },
    ],
    workspaces: [{ _id: workspaceId, name: 'Stage', ownerId, isArchived: false }],
    workspacemembers: [{ workspaceId, userId: ownerId, role: 'owner' }],
    documentpermissions: [
      { documentId: active._id, grantedByUserId: ownerId, grantedToUserId: id(), permission: 'admin' },
    ],
    reminders: [
      {
        userId: ownerId,
        documentId: active._id,
        daysBefore: 30,
        status: 'completed',
        dueDate: createdAt,
      },
    ],
    notifications: [{ userId: ownerId, title: 'Existing notification', isRead: false }],
  };
  for (const [name, records] of Object.entries(fixtures)) await db.collection(name).insertMany(records);
  await db
    .collection('folders')
    .createIndex({ workspaceId: 1, parentId: 1, name: 1, isDeleted: 1 }, { unique: true });
  const snapshot = async () =>
    Promise.all(
      (await db.listCollections().toArray())
        .map((c) => c.name)
        .sort()
        .map(async (name) => [
          name,
          await db.collection(name).find().sort({ _id: 1 }).toArray(),
          await db.collection(name).indexes(),
        ]),
    );
  const run = async (apply) => {
    const result = await promisify(execFile)(
      process.execPath,
      ['server/dist/scripts/migrateVault.js', ...(apply ? ['--apply'] : [])],
      {
        windowsHide: true,
        env: { ...process.env, NODE_ENV: 'test', MONGODB_URI: uri, EMAIL_PROVIDER: 'none' },
      },
    );
    assert.match(result.stdout, apply ? /apply: true/ : /apply: false/);
  };
  const before = await snapshot();
  await run(false);
  assert.deepEqual(await snapshot(), before);
  console.log('PASS dry-run unchanged collections, records and indexes');
  await run(true);
  await run(true);
  for (const name of ['users', 'folders', 'workspaces', 'workspacemembers', 'notifications'])
    assert.deepEqual(await db.collection(name).find().toArray(), fixtures[name]);
  const documents = db.collection('documents');
  assert.equal(await documents.countDocuments(), 3);
  const updated = await documents.findOne({ _id: active._id });
  assert.equal(updated.versions.length, 1);
  assert.equal(updated.versions[0].storageKey, 'original');
  assert.equal(updated.isDeleted, false);
  const held = await documents.findOne({ _id: bin._id });
  assert.equal(held.binScope, 'personal');
  assert.equal(held.purgeAt.getTime() - deletedAt.getTime(), 30 * 86400000);
  assert.equal(await documents.countDocuments({ _id: bin._id, isDeleted: true, isPersonal: true }), 0);
  assert.deepEqual(await documents.findOne({ _id: legacy._id }), legacy);
  assert.equal(await db.collection('reminders').countDocuments({ status: 'active' }), 6);
  assert.deepEqual(
    await db.collection('reminders').findOne({ status: 'completed' }),
    fixtures.reminders[0],
  );
  assert.equal(
    await db
      .collection('documentpermissions')
      .countDocuments({ permission: 'view', recipientMembership: null }),
    1,
  );
  console.log(
    'PASS two CLI applies, preserved records, held legacy tombstone, version, 30-day recovery and schedule',
  );
} finally {
  await client.close();
  await stage.stop();
}
