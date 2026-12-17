import { backfill } from '../services/backfill.js';
import { vi } from 'vitest';
import request from 'supertest';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi as vitest } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { app } from '../app.js';
import { DocumentModel } from '../models/Document.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { TokenService } from '../services/tokenService.js';
import { AppError } from '../utils/AppError.js';
import { MAX_FILE_SIZE, validateFile } from '../utils/fileValidator.js';
import { env } from '../config/env.js';
import { DocumentService } from '../services/documentService.js';
import { StorageServiceError, SIGNED_URL_EXPIRY_SECONDS } from '../services/storageService.js';
import { describeSmokeFailure } from '../scripts/supabaseSmokeDiagnostics.js';
import { getSupabaseServerKeyType } from '../config/supabaseKey.js';
import { Reminder } from '../models/Reminder.js';
import { Notification } from '../models/Notification.js';
import { ReminderService, deliveryTime } from '../services/reminderService.js';
import { EmailService } from '../services/emailService.js';
import { status } from '../services/checklist.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { Folder } from '../models/Folder.js';
import { migrate } from '../services/migration.js';

const { mockGetSupabaseClient } = vi.hoisted(() => ({
  mockGetSupabaseClient: vi.fn(),
}));

vi.mock('../config/supabase.js', () => ({
  getSupabaseClient: mockGetSupabaseClient,
  SUPABASE_BUCKET: 'test-private-documents',
}));

const pdfBuffer = Buffer.from('%PDF-1.7\nvalid test document');
let mongod: MongoMemoryReplSet;
let storageClient: {
  storage: {
    getBucket: ReturnType<typeof vitest.fn>;
    from: ReturnType<typeof vitest.fn>;
  };
};
let uploadObject: ReturnType<typeof vitest.fn>;
let signedUrl: ReturnType<typeof vitest.fn>;
let removeObject: ReturnType<typeof vitest.fn>;
let existsObject: ReturnType<typeof vitest.fn>;

function setStorageClient(options?: { publicBucket?: boolean }): void {
  uploadObject = vitest.fn().mockResolvedValue({ error: null });
  signedUrl = vitest.fn().mockResolvedValue({
    data: { signedUrl: 'https://storage.example/signed-document' },
    error: null,
  });
  removeObject = vitest.fn().mockResolvedValue({ error: null });
  existsObject = vitest.fn().mockResolvedValue({ data: true, error: null });
  storageClient = {
    storage: {
      getBucket: vitest.fn().mockResolvedValue({
        data: { public: options?.publicBucket ?? false },
        error: null,
      }),
      from: vitest.fn(() => ({
        upload: uploadObject,
        createSignedUrl: signedUrl,
        remove: removeObject,
        exists: existsObject,
      })),
    },
  };
  mockGetSupabaseClient.mockReturnValue(storageClient as unknown as SupabaseClient);
}

async function createAuthenticatedUser(quotaBytes = 950 * 1024 * 1024) {
  const user = await User.create({
    email: `user-${new Types.ObjectId().toString()}@example.com`,
    name: 'Document Owner',
    passwordHash: 'test-hash',
    storageQuotaBytes: quotaBytes,
  });
  const rawToken = TokenService.generateRandomToken(32);
  await Session.create({
    userId: user._id,
    tokenHash: TokenService.hashToken(rawToken),
    expiresAt: new Date(Date.now() + 60_000),
  });
  return {
    user,
    cookie: `apnavault_session=${rawToken}; apnavault_csrf=test-csrf`,
  };
}

function uploadRequest(cookie: string, filename = 'identity.pdf', buffer = pdfBuffer) {
  return request(app)
    .post('/api/v1/documents')
    .set('Cookie', cookie)
    .set('X-CSRF-Token', 'test-csrf')
    .field('title', 'Identity document')
    .field('category', 'identity')
    .field('tags', JSON.stringify(['personal']))
    .attach('file', buffer, { filename, contentType: 'application/pdf' });
}

beforeAll(async () => {
  mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), Session.deleteMany({}), DocumentModel.deleteMany({})]);
  mockGetSupabaseClient.mockReset();
  setStorageClient();
});

import sharp from 'sharp';
import { fingerprint, distance } from '../services/fingerprint.js';

describe('Personal duplicate checks', () => {
  const send = (cookie: string, key = crypto.randomUUID(), confirmMatch = '', bytes = pdfBuffer) =>
    request(app)
      .post('/api/v1/documents')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .field('category', 'other')
      .field('title', 'Copy')
      .field('requestKey', key)
      .field(confirmMatch ? { confirmMatch } : {})
      .attach('file', bytes, 'renamed.pdf');
  const groups = (cookie: string) =>
    request(app).get('/api/v1/documents/duplicates').set('Cookie', cookie);
  it('replays a key once, isolates owners and requires explicit approval for another copy', async () => {
    const { cookie, user } = await createAuthenticatedUser(),
      other = await createAuthenticatedUser();
    const key = crypto.randomUUID();
    const id = (await send(cookie, key).expect(201)).body.data.document.id;
    expect((await send(cookie, key).expect(201)).body.data.document.id).toBe(id);
    await send(cookie, key, '', Buffer.from('%PDF-different')).expect(409);
    const match = (await uploadRequest(cookie).expect(409)).body.error.details;
    expect(match.existing.id).toBe(id);
    expect(JSON.stringify(match)).not.toContain('storageKey');
    expect(uploadObject).toHaveBeenCalledTimes(1);
    await send(other.cookie).expect(201);
    await send(cookie, crypto.randomUUID(), id).expect(201);
    expect((await groups(cookie)).body.data.groups[0].potential).toBe(pdfBuffer.length);
    expect((await groups(other.cookie)).body.data.groups).toEqual([]);
    expect((await User.findById(user.id))?.storageUsedBytes).toBe(pdfBuffer.length * 2);
  });
  it('offers recovery without restoring a deleted document or charging twice', async () => {
    const { user, cookie } = await createAuthenticatedUser();
    const id = (await uploadRequest(cookie)).body.data.document.id;
    await DocumentService.delete(user._id, id);
    expect((await send(cookie).expect(409)).body.error.details.existing.inBin).toBe(true);
    expect((await DocumentModel.findById(id))?.isDeleted).toBe(true);
    expect((await User.findById(user.id))?.storageUsedBytes).toBe(pdfBuffer.length);
  });
  it('shows a match at full quota but refuses an extra copy', async () => {
    const { cookie } = await createAuthenticatedUser(pdfBuffer.length);
    const id = (await send(cookie).expect(201)).body.data.document.id;
    expect((await send(cookie).expect(409)).body.error.details.existing.id).toBe(id);
    await send(cookie, crypto.randomUUID(), id).expect(413);
    expect(uploadObject).toHaveBeenCalledTimes(1);
  });
  it('serializes concurrent identical uploads with sufficient quota', async () => {
    const { cookie } = await createAuthenticatedUser();
    const responses = await Promise.all([send(cookie), send(cookie)]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(uploadObject).toHaveBeenCalledTimes(1);
  });
  it('rejects invalid profile and folder before storage', async () => {
    const { cookie } = await createAuthenticatedUser();
    for (const name of ['folderId', 'profileId'])
      await request(app)
        .post('/api/v1/documents')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', 'test-csrf')
        .field('category', 'other')
        .field('title', 'File')
        .field(name, new Types.ObjectId().toString())
        .attach('file', pdfBuffer, 'a.pdf')
        .expect(404);
    expect(uploadObject).not.toHaveBeenCalled();
  });
  it('does not suggest low-information matches and never trusts a supplied checksum', async () => {
    const { cookie } = await createAuthenticatedUser();
    const original = (await uploadRequest(cookie).expect(201)).body.data.document;
    const blank = await sharp({ create: { width: 200, height: 200, channels: 3, background: 'white' } })
      .png()
      .toBuffer();
    expect((await fingerprint(blank, 'image/png')).bands).toEqual([]);
    const check = await request(app)
      .post('/api/v1/documents/check')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .field('fileChecksum', original.fileChecksum)
      .attach('file', Buffer.from('%PDF-1.7 another file'), 'identity.pdf')
      .expect(200);
    expect(check.body.data.kind).toBe('Unique document');
    await request(app).get('/api/v1/documents/duplicates').expect(401);
    await request(app)
      .post('/api/v1/documents/check')
      .set('Cookie', cookie)
      .attach('file', pdfBuffer, 'test.pdf')
      .expect(403);
  });
  it('compares rotated and recompressed scans without equating their bytes', async () => {
    const original = await sharp(
      Buffer.from(
        '<svg width="240" height="300"><rect width="240" height="300" fill="white"/><path d="M10 24h200M10 60h100M10 100h140M10 160h60M10 210h180M10 245h90" stroke="black" stroke-width="14"/></svg>',
      ),
    )
      .png()
      .toBuffer();
    const variant = await sharp(original).resize(128).rotate(90).jpeg().toBuffer();
    const a = await fingerprint(original, 'image/png'),
      b = await fingerprint(variant, 'image/jpeg');
    expect(a.fileChecksum).not.toBe(b.fileChecksum);
    expect(distance(a.visual, b.visual)).toBeLessThanOrEqual(10);
    const { cookie } = await createAuthenticatedUser();
    await request(app)
      .post('/api/v1/documents')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .field('category', 'other')
      .field('title', 'Original')
      .attach('file', original, 'example.png')
      .expect(201);
    const r = await request(app)
      .post('/api/v1/documents/check')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .attach('file', variant, 'example.jpg')
      .expect(200);
    expect(r.body.data.bits).toBeLessThanOrEqual(10);
    await expect(fingerprint(Buffer.from([255, 216, 255]), 'image/jpeg')).rejects.toThrow(
      'Invalid image',
    );
  });
});

describe('Document file validation', () => {
  it('accepts supported signatures and rejects empty, oversized, mismatched MIME, extension, or content', () => {
    validateFile({
      originalname: 'valid.pdf',
      mimetype: 'application/pdf',
      size: pdfBuffer.length,
      buffer: pdfBuffer,
    });

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    validateFile({
      originalname: 'valid.png',
      mimetype: 'image/png',
      size: png.length,
      buffer: png,
    });
    validateFile({
      originalname: 'valid.jpeg',
      mimetype: 'image/jpeg',
      size: jpeg.length,
      buffer: jpeg,
    });
    expect(() =>
      validateFile({
        originalname: 'empty.pdf',
        mimetype: 'application/pdf',
        size: 0,
        buffer: Buffer.alloc(0),
      }),
    ).toThrow('must not be empty');
    expect(() =>
      validateFile({
        originalname: 'large.pdf',
        mimetype: 'application/pdf',
        size: MAX_FILE_SIZE + 1,
        buffer: pdfBuffer,
      }),
    ).toThrow('10 MiB');
    expect(() =>
      validateFile({
        originalname: 'wrong.png',
        mimetype: 'application/pdf',
        size: pdfBuffer.length,
        buffer: pdfBuffer,
      }),
    ).toThrow('extension');
    expect(() =>
      validateFile({
        originalname: 'fake.pdf',
        mimetype: 'application/pdf',
        size: 8,
        buffer: png,
      }),
    ).toThrow('contents');
    expect(() =>
      validateFile({
        originalname: 'fake.gif',
        mimetype: 'image/gif',
        size: png.length,
        buffer: png,
      }),
    ).toThrow('Only PDF');
  });
});

describe('Supabase smoke test diagnostics', () => {
  it('accepts only server-side Supabase key formats for storage credentials', () => {
    const serviceRolePayload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString(
      'base64url',
    );
    const anonymousPayload = Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url');

    expect(getSupabaseServerKeyType('sb_secret_test-value')).toBe('secret');
    expect(getSupabaseServerKeyType('sb_publishable_test-value')).toBe('publishable');
    expect(getSupabaseServerKeyType(`header.${serviceRolePayload}.signature`)).toBe('service_role');
    expect(getSupabaseServerKeyType(`header.${anonymousPayload}.signature`)).toBe('invalid');
    expect(getSupabaseServerKeyType('not-a-server-key')).toBe('invalid');
  });

  it('reports safe provider context without leaking keys, URLs, or test content', () => {
    const details = describeSmokeFailure(
      'upload_object',
      new StorageServiceError('upload_object', 'Document upload failed'),
      {
        ...env,
        SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test-only-secret',
      },
      ['private smoke-test document contents'],
    );

    expect(details).toMatchObject({
      operation: 'upload_object',
      category: 'supabase_api',
      message: 'Document upload failed',
    });
    expect(JSON.stringify(details)).not.toContain('sb_secret_test-only-secret');
    expect(JSON.stringify(details)).not.toContain('private smoke-test document contents');
    expect(JSON.stringify(details)).not.toContain('https://');
  });

  it('reports safe provider error name, status, and code', () => {
    const details = describeSmokeFailure(
      'upload_object',
      new StorageServiceError('upload_object', 'Document upload failed', {
        name: 'StorageApiError',
        message: 'Bucket policy denied https://storage.example/object?token=private',
        statusCode: 403,
        code: 'AccessDenied',
      }),
      env,
    );

    expect(details).toEqual({
      operation: 'upload_object',
      category: 'supabase_api',
      message: 'Bucket policy denied [REDACTED_URL]',
      name: 'StorageApiError',
      status: 403,
      code: 'AccessDenied',
    });
  });

  it('explains Storage signature failures without exposing Authorization material', () => {
    const authorizationJwt = 'header.private-token.signature';
    const details = describeSmokeFailure(
      'check_private_bucket',
      new StorageServiceError('check_private_bucket', 'Private document storage is unavailable', {
        name: 'StorageApiError',
        message: `signature verification failed: Bearer ${authorizationJwt}`,
        status: 400,
        code: 'AccessDenied',
      }),
      {
        ...env,
        SUPABASE_STORAGE_AUTHORIZATION_JWT: authorizationJwt,
      },
    );

    expect(details).toMatchObject({
      category: 'supabase_api',
      message: expect.stringContaining('current service_role API key for this project'),
      status: 400,
      code: 'AccessDenied',
    });
    expect(JSON.stringify(details)).not.toContain(authorizationJwt);
  });

  it('redacts configured credentials and authorization material from provider messages', () => {
    const testEnv = {
      ...env,
      SUPABASE_URL: 'https://project.example',
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test-only-secret',
    };
    const details = describeSmokeFailure(
      'check_private_bucket',
      new StorageServiceError('check_private_bucket', 'Private document storage is unavailable', {
        name: 'StorageApiError',
        message: `Denied ${testEnv.SUPABASE_URL} ${testEnv.SUPABASE_SERVICE_ROLE_KEY} Authorization: Bearer eyJhbGci.signature.payload`,
        status: 401,
        code: 'AccessDenied',
      }),
      testEnv,
    );

    const serialized = JSON.stringify(details);
    expect(serialized).not.toContain(testEnv.SUPABASE_URL);
    expect(serialized).not.toContain(testEnv.SUPABASE_SERVICE_ROLE_KEY);
    expect(serialized).not.toContain('eyJhbGci.signature.payload');
    expect(details).toMatchObject({
      operation: 'check_private_bucket',
      category: 'supabase_api',
      status: 401,
      code: 'AccessDenied',
    });
  });
});

describe('Document API', () => {
  it('requires authentication for document operations', async () => {
    const response = await request(app).get('/api/v1/documents');
    expect(response.status).toBe(401);
    expect(response.body.error.message).toContain('Authentication required');
  });

  it('uploads a valid file with a random key, sanitized filename, checksum, and quota reservation', async () => {
    const { user, cookie } = await createAuthenticatedUser();
    const response = await uploadRequest(cookie, '..\\private\\identity.pdf');

    expect(response.status).toBe(201);
    expect(response.body.data.document.fileName).toBe('identity.pdf');
    expect(response.body.data.document.ownerId).toBeUndefined();
    expect(response.body.data.document.fileChecksum).toBe(
      '9260151371056588d1d4eb733b7d9a76cea400bc4ac4cec6f0b4a69319cceeb3',
    );
    const storedDocument = await DocumentModel.findById(response.body.data.document.id);
    expect(storedDocument?.storageKey).toMatch(/^[0-9a-f-]{36}$/i);
    expect(storedDocument?.storageKey).not.toContain('identity');
    expect((await User.findById(user._id))?.storageUsedBytes).toBe(pdfBuffer.length);
    expect(uploadObject).toHaveBeenCalledOnce();
  });

  it('rejects unsupported file signatures before storage upload', async () => {
    const { cookie } = await createAuthenticatedUser();
    const response = await uploadRequest(cookie, 'not-a-pdf.pdf', Buffer.from('not a PDF'));
    expect(response.status).toBe(400);
    expect(uploadObject).not.toHaveBeenCalled();
  });

  it('enforces the 10 MiB multipart request limit', async () => {
    const { cookie } = await createAuthenticatedUser();
    const oversizedBuffer = Buffer.alloc(MAX_FILE_SIZE + 1);
    pdfBuffer.copy(oversizedBuffer);
    const response = await uploadRequest(cookie, 'large.pdf', oversizedBuffer);
    expect(response.status).toBe(413);
    expect(response.body.error.message).toContain('10 MiB');
    expect(uploadObject).not.toHaveBeenCalled();
  });

  it('rejects uploads that would exceed the configured quota', async () => {
    const { user, cookie } = await createAuthenticatedUser(pdfBuffer.length - 1);
    const response = await uploadRequest(cookie);
    expect(response.status).toBe(413);
    expect(response.body.error.message).toBe('Storage quota exceeded');
    expect(uploadObject).not.toHaveBeenCalled();
    expect((await User.findById(user._id))?.storageUsedBytes).toBe(0);
  });

  it('applies the configured per-user quota cap to existing users without rewriting their quota', async () => {
    const previousQuota = env.APP_STORAGE_QUOTA_BYTES;
    env.APP_STORAGE_QUOTA_BYTES = pdfBuffer.length - 1;
    const { user, cookie } = await createAuthenticatedUser(5 * 1024 * 1024 * 1024);

    try {
      const response = await uploadRequest(cookie);
      expect(response.status).toBe(413);
      expect((await User.findById(user._id))?.storageQuotaBytes).toBe(5 * 1024 * 1024 * 1024);
      expect((await User.findById(user._id))?.storageUsedBytes).toBe(0);
    } finally {
      env.APP_STORAGE_QUOTA_BYTES = previousQuota;
    }
  });

  it('atomically prevents concurrent uploads from exceeding the quota', async () => {
    const { user, cookie } = await createAuthenticatedUser(pdfBuffer.length);
    const [first, second] = await Promise.all([
      uploadRequest(cookie, 'first.pdf'),
      uploadRequest(cookie, 'second.pdf', Buffer.from('%PDF-1.7\nother test document')),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 413]);
    expect((await User.findById(user._id))?.storageUsedBytes).toBe(pdfBuffer.length);
    expect(await DocumentModel.countDocuments({ ownerId: user._id })).toBe(1);
  });

  it('does not issue download links or delete documents owned by another user', async () => {
    const owner = await createAuthenticatedUser();
    const otherUser = await createAuthenticatedUser();
    const upload = await uploadRequest(owner.cookie);
    const id = upload.body.data.document.id;

    const download = await request(app)
      .get(`/api/v1/documents/${id}/download`)
      .set('Cookie', otherUser.cookie);
    const detail = await request(app).get(`/api/v1/documents/${id}`).set('Cookie', otherUser.cookie);
    const otherUserList = await request(app).get('/api/v1/documents').set('Cookie', otherUser.cookie);
    const deletion = await request(app)
      .delete(`/api/v1/documents/${id}`)
      .set('Cookie', otherUser.cookie)
      .set('X-CSRF-Token', 'test-csrf');

    expect(download.status).toBe(404);
    expect(detail.status).toBe(404);
    expect(otherUserList.status).toBe(200);
    expect(otherUserList.body.data.documents).toHaveLength(0);
    expect(deletion.status).toBe(404);
    expect(signedUrl).not.toHaveBeenCalled();
    expect(removeObject).not.toHaveBeenCalled();
    expect(await DocumentModel.findById(id)).not.toBeNull();
  });

  it('lists only owned documents, signs downloads after ownership checks, and deletes storage and metadata', async () => {
    const { user, cookie } = await createAuthenticatedUser();
    const upload = await uploadRequest(cookie);
    const id = upload.body.data.document.id;

    const list = await request(app).get('/api/v1/documents').set('Cookie', cookie);
    expect(list.status).toBe(200);
    expect(list.body.data.documents).toHaveLength(1);

    const detail = await request(app).get(`/api/v1/documents/${id}`).set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.data.document.id).toBe(id);

    const download = await request(app).get(`/api/v1/documents/${id}/download`).set('Cookie', cookie);
    expect(download.status).toBe(200);
    expect(download.body.data.url).toBe('https://storage.example/signed-document');
    expect(signedUrl).toHaveBeenCalledWith(
      expect.stringMatching(/^[0-9a-f-]{36}$/i),
      SIGNED_URL_EXPIRY_SECONDS,
    );

    await request(app)
      .delete(`/api/v1/documents/${id}`)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .expect(200);
    expect(removeObject).not.toHaveBeenCalled();
    const deletion = await request(app)
      .post('/api/v1/vault/bin/' + id)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .send({ action: 'purge' });
    expect(deletion.status).toBe(200);
    expect(removeObject).toHaveBeenCalledOnce();
    expect(await DocumentModel.findById(id)).toBeNull();
    expect((await User.findById(user._id))?.storageUsedBytes).toBe(0);
  });

  it('finalizes a pending deletion when the object is already absent from storage', async () => {
    const { user, cookie } = await createAuthenticatedUser();
    const upload = await uploadRequest(cookie);
    existsObject.mockResolvedValueOnce({ data: false, error: { status: 404 } });

    await request(app)
      .delete(`/api/v1/documents/${upload.body.data.document.id}`)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .expect(200);
    expect(removeObject).not.toHaveBeenCalled();
    const deletion = await request(app)
      .post('/api/v1/vault/bin/' + upload.body.data.document.id)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .send({ action: 'purge' });

    expect(deletion.status).toBe(200);
    expect(removeObject).not.toHaveBeenCalled();
    expect(await DocumentModel.findById(upload.body.data.document.id)).toBeNull();
    expect((await User.findById(user._id))?.storageUsedBytes).toBe(0);
  });

  it('returns safe 503 errors when storage configuration is missing without breaking health routes', async () => {
    mockGetSupabaseClient.mockImplementation(() => {
      throw new AppError('Document storage is not configured', 503);
    });
    const { cookie } = await createAuthenticatedUser();

    const list = await request(app).get('/api/v1/documents').set('Cookie', cookie);
    const health = await request(app).get('/api/v1/health');
    expect(list.status).toBe(503);
    expect(list.body.error.message).toBe('Document storage is not configured');
    expect(health.status).toBe(200);
  });

  it('refuses an unknown storage privacy flag before uploading bytes', async () => {
    storageClient.storage.getBucket.mockResolvedValueOnce({ data: {}, error: null });
    const { cookie } = await createAuthenticatedUser();
    expect((await uploadRequest(cookie)).status).toBe(503);
    expect(uploadObject).not.toHaveBeenCalled();
  });

  it('rejects public storage buckets and does not expose provider error details', async () => {
    setStorageClient({ publicBucket: true });
    const { cookie } = await createAuthenticatedUser();
    const response = await uploadRequest(cookie);
    expect(response.status).toBe(503);
    expect(response.body.error.message).toBe('Private document storage is unavailable');
    expect(response.body.error.message).not.toContain('Supabase');
  });

  it('cleans up the uploaded object and quota reservation if database persistence fails', async () => {
    const { user, cookie } = await createAuthenticatedUser();
    const createSpy = vitest
      .spyOn(DocumentModel, 'create')
      .mockRejectedValueOnce(new Error('database failure'));

    try {
      const response = await uploadRequest(cookie);
      expect(response.status).toBe(503);
      expect(removeObject).toHaveBeenCalledOnce();
      expect((await User.findById(user._id))?.storageUsedBytes).toBe(0);
      expect(await DocumentModel.countDocuments()).toBe(0);
    } finally {
      createSpy.mockRestore();
    }
  });

  it('retains the purge lock and quota when storage deletion fails', async () => {
    const { user, cookie } = await createAuthenticatedUser();
    const upload = await uploadRequest(cookie);
    removeObject.mockResolvedValueOnce({ error: { message: 'private provider details' } });
    await request(app)
      .delete(`/api/v1/documents/${upload.body.data.document.id}`)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .expect(200);
    expect(removeObject).not.toHaveBeenCalled();
    const deletion = await request(app)
      .post('/api/v1/vault/bin/' + upload.body.data.document.id)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'test-csrf')
      .send({ action: 'purge' });

    expect(deletion.status).toBe(503);
    expect(deletion.body.error.message).toBe('Document deletion failed');
    expect(
      await DocumentModel.countDocuments({
        _id: upload.body.data.document.id,
        isDeleted: true,
        purging: true,
      }),
    ).toBe(1);
    expect((await User.findById(user._id))?.storageUsedBytes).toBe(pdfBuffer.length);
  });

  it('reconciles a tombstoned delete after transactional MongoDB cleanup fails', async () => {
    const { user, cookie } = await createAuthenticatedUser();
    const upload = await uploadRequest(cookie);
    const documentId = upload.body.data.document.id;
    const updateSpy = vitest
      .spyOn(User, 'updateOne')
      .mockRejectedValueOnce(new Error('database unavailable'));

    try {
      await request(app)
        .delete(`/api/v1/documents/${documentId}`)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', 'test-csrf')
        .expect(200);
      expect(removeObject).not.toHaveBeenCalled();
      const deletion = await request(app)
        .post('/api/v1/vault/bin/' + documentId)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', 'test-csrf')
        .send({ action: 'purge' });

      expect(deletion.status).toBe(503);
      expect(await DocumentModel.countDocuments({ _id: documentId, isDeleted: true })).toBe(1);
      expect((await User.findById(user._id))?.storageUsedBytes).toBe(pdfBuffer.length);
    } finally {
      updateSpy.mockRestore();
    }

    await DocumentService.reconcilePendingDeletions();

    expect(await DocumentModel.findById(documentId)).toBeNull();
    expect((await User.findById(user._id))?.storageUsedBytes).toBe(0);
    expect(removeObject).toHaveBeenCalledTimes(2);
  });

  it('releases quota when storage upload fails', async () => {
    const { user, cookie } = await createAuthenticatedUser();
    uploadObject.mockResolvedValueOnce({ error: { message: 'private provider details' } });
    const response = await uploadRequest(cookie);

    expect(response.status).toBe(503);
    expect(response.body.error.message).toBe('Document upload failed');
    expect(response.body.error.message).not.toContain('private provider details');
    expect((await User.findById(user._id))?.storageUsedBytes).toBe(0);
  });

  it('retains the quota reservation if failed storage cleanup may have left an orphan object', async () => {
    const { user, cookie } = await createAuthenticatedUser();
    const errorSpy = vitest.spyOn(console, 'error').mockImplementation(() => undefined);
    uploadObject.mockResolvedValueOnce({ error: { message: 'private provider details' } });
    removeObject.mockResolvedValue({ error: { message: 'cleanup unavailable' } });

    try {
      const response = await uploadRequest(cookie);
      expect(response.status).toBe(503);
      expect(response.body.error.message).toBe('Document upload failed');
      expect((await User.findById(user._id))?.storageUsedBytes).toBe(pdfBuffer.length);
      expect(errorSpy).toHaveBeenCalledWith(
        '[Documents] Failed to clean up an incomplete storage upload',
      );
    } finally {
      errorSpy.mockRestore();
    }
  });
});

function api(cookie: string) {
  const headers = { Cookie: cookie, 'X-CSRF-Token': 'test-csrf' };
  return {
    get: (path: string) =>
      request(app)
        .get('/api/v1/' + path)
        .set(headers),
    post: (path: string) =>
      request(app)
        .post('/api/v1/' + path)
        .set(headers),
    put: (path: string) =>
      request(app)
        .put('/api/v1/' + path)
        .set(headers),
    patch: (path: string) =>
      request(app)
        .patch('/api/v1/' + path)
        .set(headers),
    delete: (path: string) =>
      request(app)
        .delete('/api/v1/' + path)
        .set(headers),
  };
}
async function family() {
  const owner = await createAuthenticatedUser(),
    recipient = await createAuthenticatedUser();
  const a = api(owner.cookie),
    b = api(recipient.cookie);
  const inv = (
    await a.post('invitations').send({ email: recipient.user.email, role: 'member' }).expect(201)
  ).body.data.invitation;
  await b
    .patch('invitations/' + inv.id + '/respond')
    .send({ action: 'accept' })
    .expect(200);
  const id = (await uploadRequest(owner.cookie).expect(201)).body.data.document.id;
  const grant = (permission: string, workspaceId = inv.workspaceId) =>
    a.put('vault/share/' + id).send({ recipient: recipient.user.id, workspaceId, permission });
  return { owner, recipient, a, b, id, grant, workspaceId: inv.workspaceId };
}
it('counts without downloading, checks stored bytes and backfills a legacy document once', async () => {
  const { id } = await family();
  const original = await DocumentModel.findById(id);
  await DocumentModel.updateOne({ _id: id }, { $unset: { fingerprintedAt: 1 } });
  const bad = Buffer.from(pdfBuffer);
  bad[bad.length - 1] ^= 1;
  const download = vi
    .fn()
    .mockResolvedValueOnce({ data: new Blob([new Uint8Array(bad)]) })
    .mockResolvedValue({ data: new Blob([new Uint8Array(pdfBuffer)]) });
  storageClient.storage.from.mockReturnValue({ download });
  expect(await backfill()).toEqual({ pending: 1, changed: 0, failed: 0 });
  expect(download).not.toHaveBeenCalled();
  expect(await backfill(true)).toEqual({ pending: 1, changed: 0, failed: 1 });
  expect(await backfill(true)).toEqual({ pending: 1, changed: 1, failed: 0 });
  expect(await backfill(true)).toEqual({ pending: 0, changed: 0, failed: 0 });
  expect(download).toHaveBeenCalledTimes(2);
  const updated = await DocumentModel.findById(id);
  expect(updated?.fileChecksum).toBe(original?.fileChecksum);
  expect(updated?.versions).toHaveLength(1);
});

it('replays a version retry without another storage charge and rejects key reuse', async () => {
  const { a, id, owner } = await family();
  const key = crypto.randomUUID();
  const revision = Buffer.from('%PDF-1.7 revision');
  const replace = (bytes: Buffer) =>
    a
      .post('vault/versions/' + id)
      .field('requestKey', key)
      .attach('file', bytes, 'update.pdf');
  await replace(revision).expect(200);
  await replace(revision).expect(200);
  await replace(pdfBuffer).expect(409);
  expect((await DocumentModel.findById(id))?.versions).toHaveLength(2);
  expect((await User.findById(owner.user.id))?.storageUsedBytes).toBe(
    pdfBuffer.length + revision.length,
  );
  expect(uploadObject).toHaveBeenCalledTimes(2);
});

const metadata = {
  title: 'Renewed policy',
  category: 'insurance',
  issueDate: '',
  expiryDate: '2040-01-01',
};
describe('Vault lifecycle', () => {
  it('enforces verified grants, editor limits, immutable history, quota, revocation and timeline privacy', async () => {
    const { a, b, owner, id, grant, recipient } = await family();
    const versions = 'vault/versions/' + id;
    await b.get('documents/' + id + '/preview').expect(404);
    await grant('view').expect(403);
    await User.updateOne({ _id: recipient.user._id }, { isEmailVerified: true });
    await grant('view', new Types.ObjectId().toString()).expect(403);
    await grant('view').expect(200);
    await b.get('documents/' + id + '/download').expect(200);
    await b
      .patch('vault/metadata/' + id)
      .send(metadata)
      .expect(403);
    await b.delete('documents/' + id).expect(404);
    await grant('edit').expect(200);
    await b
      .put('vault/share/' + id)
      .send({})
      .expect(403);
    await b
      .patch('vault/metadata/' + id)
      .send(metadata)
      .expect(200);
    const next = Buffer.from('%PDF-1.7\nversion two');
    await b.post(versions).attach('file', next, 'new.pdf').expect(200);
    await b
      .post(versions + '/1')
      .send({ action: 'restore' })
      .expect(403);
    await b
      .post(versions + '/1')
      .send({ action: 'preview' })
      .expect(200);
    await a
      .post(versions + '/1')
      .send({ action: 'restore' })
      .expect(200);
    const list = (await a.get(versions).expect(200)).body.data;
    expect(list).toHaveLength(3);
    expect(JSON.stringify(list)).not.toContain('storageKey');
    expect((await User.findById(owner.user.id))?.storageUsedBytes).toBe(pdfBuffer.length + next.length);
    expect((await b.get('vault/activity?document=' + id)).body.data.events.length).toBeGreaterThan(1);
    await grant('revoke').expect(200);
    await b.get(versions).expect(404);
    await b
      .post(versions + '/1')
      .send({ action: 'download' })
      .expect(404);
    expect((await b.get('vault/activity?document=' + id)).body.data.events).toHaveLength(0);
    await a.delete('documents/' + id).expect(200);
    await a
      .post('vault/bin/' + id)
      .send({ action: 'purge' })
      .expect(200);
    expect(removeObject).toHaveBeenCalledTimes(2);
    expect((await User.findById(owner.user.id))?.storageUsedBytes).toBe(0);
  });
  it('blocks cross-owner folders and invalidates a grant on removal and rejoin', async () => {
    const { a, b, id, workspaceId, recipient, grant } = await family();
    const folder = (await a.post('folders').send({ name: 'Private' }).expect(201)).body.data.folder;
    expect((await b.get('folders')).body.data.folders).toHaveLength(0);
    await b.delete('folders/' + folder.id).expect(404);
    await User.updateOne({ _id: recipient.user.id }, { isEmailVerified: true });
    await grant('view').expect(200);
    await a.delete('invitations/members/' + recipient.user.id).expect(200);
    await b.get('documents/' + id).expect(404);
    await WorkspaceMember.create({ workspaceId, userId: recipient.user.id, role: 'member' });
    await b.get('documents/' + id).expect(404);
  });
  it('suspends alerts and checklist links, restores to root and only purges due files', async () => {
    const { a, b, id, workspaceId, recipient, grant } = await family();
    await User.updateOne({ _id: recipient.user.id }, { isEmailVerified: true });
    await grant('view').expect(200);
    const folder = (await a.post('folders').send({ name: 'Home' })).body.data.folder;
    await a
      .patch('documents/' + id + '/move')
      .send({ folderId: folder.id })
      .expect(200);
    await a
      .patch('vault/metadata/' + id)
      .send(metadata)
      .expect(200);
    const change = (body: object) => a.post('vault/checklist').send(body).expect(200);
    const profile = (
      await change({ action: 'create', workspaceId, name: 'Sam', relationship: 'Father' })
    ).body.data.id;
    await change({ action: 'template', id: profile, category: 'Identity' });
    const item = async () => (await a.get('vault/checklist').expect(200)).body.data.profiles[0].items[0];
    await change({ action: 'item', id: profile, item: (await item()).id, document: id });
    await b
      .post('vault/checklist')
      .send({ action: 'add', id: profile, label: 'x', category: 'test' })
      .expect(404);
    expect((await item()).status).toBe('Uploaded');
    const active = () => Reminder.countDocuments({ documentId: id, status: 'active' });
    expect(await active()).toBe(6);
    await a.delete('documents/' + id).expect(200);
    await b.get('documents/' + id).expect(404);
    expect((await a.get('documents')).body.data.documents).toHaveLength(0);
    expect((await a.get('vault/bin')).body.data).toHaveLength(1);
    expect((await b.get('vault/bin')).body.data).toHaveLength(0);
    await b
      .post('vault/bin/' + id)
      .send({ action: 'restore' })
      .expect(409);
    expect(await active()).toBe(0);
    expect((await item()).status).toBe('Missing');
    await DocumentService.reconcilePendingDeletions();
    expect(removeObject).not.toHaveBeenCalled();
    await Folder.updateOne({ _id: folder.id }, { isDeleted: true });
    await a
      .post('vault/bin/' + id)
      .send({ action: 'restore' })
      .expect(200);
    expect((await DocumentModel.findById(id))?.folderId).toBeNull();
    expect((await item()).status).toBe('Uploaded');
    expect(await active()).toBe(6);
    await a.delete('documents/' + id).expect(200);
    const binned = await DocumentModel.findById(id);
    expect(binned!.purgeAt!.getTime() - binned!.deletedAt!.getTime()).toBe(30 * 86400000);
    // Exact selector from the previous worker at 20e9f42
    expect(await DocumentModel.countDocuments({ isPersonal: true, isDeleted: true })).toBe(0);
    await DocumentModel.updateOne(
      { _id: id },
      { purgeAt: new Date(0), purging: true, deletedAt: new Date(Date.now() - 30 * 86400000 + 60000) },
    );
    await DocumentService.reconcilePendingDeletions();
    expect(removeObject).not.toHaveBeenCalled();
    expect(await DocumentModel.findById(id)).not.toBeNull();
    await DocumentModel.updateOne({ _id: id }, { deletedAt: new Date(Date.now() - 30 * 86400000) });
    await DocumentService.reconcilePendingDeletions();
    expect(await DocumentModel.findById(id)).toBeNull();
    expect(await Reminder.countDocuments({ documentId: id })).toBe(0);
  });
  it('uses local 9AM, unique notification keys and a recoverable email lease', async () => {
    expect(deliveryTime(new Date('2040-01-01'), 7, 'Asia/Kolkata').toISOString()).toBe(
      '2039-12-25T03:30:00.000Z',
    );
    const { a, id, owner } = await family();
    await a
      .patch('vault/metadata/' + id)
      .send(metadata)
      .expect(200);
    expect((await Reminder.distinct('daysBefore', { documentId: id })).sort((a, b) => a - b)).toEqual([
      0, 7, 15, 30, 60, 90,
    ]);
    await User.updateOne({ _id: owner.user.id }, { isEmailVerified: true, emailAlerts: true });
    const job = await Reminder.findOneAndUpdate(
      { documentId: id, daysBefore: 90 },
      { dueDate: new Date(Date.now() - 1000) },
    );
    const mail = vi
      .spyOn(EmailService, 'expiry')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    try {
      await Promise.all([
        ReminderService.checkAndGenerateReminders(),
        ReminderService.checkAndGenerateReminders(),
      ]);
      expect((await Reminder.findById(job!.id))?.status).toBe('failed');
      await Reminder.updateOne({ _id: job!.id }, { lease: new Date(0) });
      await ReminderService.checkAndGenerateReminders();
      expect((await Reminder.findById(job!.id))?.status).toBe('completed');
      expect(await Notification.countDocuments({ deliveryKey: job!.key })).toBe(1);
      expect(mail).toHaveBeenCalledTimes(2);
    } finally {
      mail.mockRestore();
    }
  });
  it('calculates expiry and exclusion independently', () => {
    expect(status(true)).toBe('Not applicable');
    expect(status(false, { expiryDate: new Date(0) }, 1)).toBe('Expired');
    expect(status(false, { expiryDate: new Date(100) }, 1)).toBe('Expiring soon');
  });
});

it('leaves legacy data alone in dry-run and initializes versions exactly once', async () => {
  const { a, id } = await family();
  await a
    .patch('vault/metadata/' + id)
    .send(metadata)
    .expect(200);
  await DocumentModel.updateOne({ _id: id }, { $unset: { versions: 1 } });
  expect((await migrate(false)).initialVersions).toBe(1);
  expect((await DocumentModel.findById(id))?.versions).toHaveLength(0);
  await migrate(true);
  expect((await migrate(true)).initialVersions).toBe(0);
  expect((await DocumentModel.findById(id))?.versions).toHaveLength(1);
  expect(await Reminder.countDocuments({ documentId: id })).toBe(6);
});
it('keeps concurrent replacement numbers contiguous and charges only committed content', async () => {
  const { a, id, owner } = await family();
  const upload = (n: number) =>
    a.post('vault/versions/' + id).attach('file', Buffer.from('%PDF-1.7\\nrevision' + n), 'test.pdf');
  const results = await Promise.all([upload(1), upload(2)]);
  expect(results.some((r) => r.status === 200)).toBe(true);
  expect(results.every((r) => [200, 409].includes(r.status))).toBe(true);
  const doc = await DocumentModel.findById(id);
  expect(doc!.versions.map((v) => v.number)).toEqual(doc!.versions.map((_, i) => i + 1));
  expect((await User.findById(owner.user.id))?.storageUsedBytes).toBe(
    doc!.versions.reduce((sum, v) => sum + v.fileSize, 0),
  );
});
it('lists safe session summaries, updates preferences and revokes sessions', async () => {
  const { a, owner } = await family();
  const account = (await a.get('vault/account').expect(200)).body.data;
  expect(account.sessions[0].current).toBe(true);
  expect(JSON.stringify(account)).not.toContain('tokenHash');
  await a
    .put('vault/preferences')
    .send({ emailAlerts: false, appAlerts: true, intervals: [30, 3] })
    .expect(200);
  expect((await User.findById(owner.user.id))?.intervals).toEqual([30, 3]);
  await a.delete('vault/sessions/all').expect(200);
  await a.get('vault/account').expect(401);
});

import { PasswordService } from '../services/passwordService.js';
it('requires the current password and revokes other sessions without exposing tokens', async () => {
  const { owner, a } = await family();
  const current = 'InitialSecret9!';
  await User.updateOne(
    { _id: owner.user.id },
    { passwordHash: await PasswordService.hashPassword(current) },
  );
  const other = await Session.create({
    userId: owner.user.id,
    tokenHash: 'synthetic-other-session',
    expiresAt: new Date(Date.now() + 60000),
  });
  const password = 'NextSecret9!';
  await a.put('vault/password').send({ current: 'wrong', password }).expect(403);
  expect((await Session.findById(other.id))?.isValid).toBe(true);
  await a.put('vault/password').send({ current, password }).expect(200);
  expect((await Session.findById(other.id))?.isValid).toBe(false);
  await a.get('vault/account').expect(200);
  expect(
    await PasswordService.verifyPassword(
      password,
      (await User.findById(owner.user.id).select('+passwordHash'))!.passwordHash,
    ),
  ).toBe(true);
}, 15000);
it('atomically preserves nested contents and scopes family changes to the owner', async () => {
  const { a, b, id, workspaceId, recipient } = await family();
  await b
    .patch('vault/family/' + workspaceId)
    .send({ name: 'Wrong' })
    .expect(403);
  await a
    .patch('vault/family/' + workspaceId)
    .send({ name: 'New family' })
    .expect(200);
  await a
    .patch('vault/family/' + workspaceId)
    .send({ member: recipient.user.id, role: 'viewer' })
    .expect(200);
  const parent = (await a.post('folders').send({ name: 'Parent' })).body.data.folder;
  const child = (await a.post('folders').send({ name: 'Child', parentId: parent.id })).body.data.folder;
  await a
    .patch('documents/' + id + '/move')
    .send({ folderId: parent.id })
    .expect(200);
  await a.delete('folders/' + parent.id).expect(200);
  expect((await DocumentModel.findById(id))?.folderId).toBeNull();
  expect((await Folder.findById(child.id))?.parentId).toBeNull();
});
