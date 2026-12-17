import { bands, fingerprint } from './fingerprint.js';
import { checkDecision } from './duplicates.js';
import { AuditLog } from '../models/AuditLog.js';
import { FamilyProfile } from '../models/FamilyProfile.js';
import { authorize, audit, families } from './access.js';
import { Folder } from '../models/Folder.js';
import { Reminder } from '../models/Reminder.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { DocumentPermission } from '../models/DocumentPermission.js';
import { Types } from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { DocumentModel, type IDocument, type Version } from '../models/Document.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import {
  assertPrivateBucketAvailable,
  assertStorageConfigured,
  createRandomStorageKey,
  deleteFromStorage,
  getSignedDownloadUrl,
  uploadToStorage,
  SIGNED_URL_EXPIRY_SECONDS,
} from './storageService.js';
import { sanitizeOriginalFilename, sha256Checksum } from '../utils/fileValidator.js';
import { syncSchedule } from './reminderService.js';

export const metadataSchema = z.object({
  requestKey: z.uuid().optional(),
  confirmMatch: z
    .string()
    .regex(/^[0-9a-f]{24}$/)
    .optional(),
  profileId: z
    .string()
    .regex(/^[0-9a-f]{24}$/)
    .optional(),
  title: z.string().trim().min(1).max(200),
  category: z.enum([
    'identity',
    'financial',
    'property',
    'insurance',
    'medical',
    'education',
    'legal',
    'other',
  ]),
  description: z.string().trim().max(2000).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(30).default([]),
  issueDate: z.string().optional(),
  expiryDate: z.string().optional(),
  folderId: z.string().nullable().optional(),
});

export interface DocumentMetadata {
  title: string;
  category: z.infer<typeof metadataSchema>['category'];
  description?: string;
  tags?: string[];
  issueDate?: string;
  expiryDate?: string;
  folderId?: string | null;
}

export interface DocumentListOptions {
  search?: string;
  category?: string;
  folderId?: string | null;
  isArchived?: boolean;
  sortBy?: string;
}

function parseDate(value: string | undefined, fieldName: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(`Invalid ${fieldName}`, 400);
  }
  return date;
}

function parseMetadata(raw: Record<string, unknown>): z.infer<typeof metadataSchema> {
  let tags = raw.tags;
  if (typeof tags === 'string') {
    try {
      tags = JSON.parse(tags) as unknown;
    } catch {
      throw new AppError('Tags must be a valid list', 400);
    }
  }
  const parsed = metadataSchema.safeParse({ ...raw, tags });
  if (!parsed.success) {
    throw new AppError(
      'Invalid document details',
      400,
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}

async function settleUpload(ownerId: Types.ObjectId, key: string, size: number, refund: boolean) {
  await User.updateOne(
    { _id: ownerId, 'pendingUploads.key': key, ...(refund ? { storageUsedBytes: { $gte: size } } : {}) },
    { $pull: { pendingUploads: { key } }, ...(refund ? { $inc: { storageUsedBytes: -size } } : {}) },
  );
}

async function cleanupUpload(ownerId: Types.ObjectId, fileSize: number, storageKey: string) {
  try {
    // A timeout can leave a committed pointer even though the client saw a failure.
    const committed = await DocumentModel.exists({
      ownerId,
      $or: [{ storageKey }, { 'versions.storageKey': storageKey }],
    });
    if (!committed) await deleteFromStorage(storageKey);
    await settleUpload(ownerId, storageKey, fileSize, !committed);
  } catch {
    console.error('[Documents] Failed to clean up an incomplete storage upload');
  }
}

async function reconcileUploads() {
  const cutoff = new Date(Date.now() - 86400000);
  const owners = await User.find({ 'pendingUploads.started': { $lt: cutoff } })
    .select('+pendingUploads')
    .limit(50);
  for (const owner of owners)
    for (const pending of owner.pendingUploads ?? []) {
      if (pending.started < cutoff) await cleanupUpload(owner._id, pending.size, pending.key);
    }
}

export function history(doc: IDocument): Version[] {
  if (doc.versions?.length) return doc.versions;
  const { storageKey, originalFileName, fileSize, mimeType, fileChecksum } = doc;
  return [
    {
      number: 1,
      uploader: doc.ownerId,
      visual: doc.visual,
      created: doc.createdAt,
      storageKey,
      originalFileName,
      fileSize,
      mimeType,
      fileChecksum,
    },
  ];
}

export async function storedFile(
  ownerId: Types.ObjectId,
  file: Express.Multer.File,
  requestKey?: string,
  decision?: { confirmMatch?: string },
) {
  const signature = await fingerprint(file.buffer, file.mimetype);
  const checksum = signature.fileChecksum;
  const storageKey = createRandomStorageKey();
  const reserved = await User.findOneAndUpdate(
    {
      _id: ownerId,
      isDeleted: false,
      'pendingUploads.checksum': { $ne: checksum },
      ...(requestKey ? { 'pendingUploads.requestKey': { $ne: requestKey } } : {}),
      $expr: {
        $lte: [
          { $add: [{ $ifNull: ['$storageUsedBytes', 0] }, file.size] },
          {
            $min: [
              { $ifNull: ['$storageQuotaBytes', env.APP_STORAGE_QUOTA_BYTES] },
              env.APP_STORAGE_QUOTA_BYTES,
            ],
          },
        ],
      },
    },
    {
      $inc: { storageUsedBytes: file.size },
      $push: {
        pendingUploads: { key: storageKey, checksum, requestKey, size: file.size, started: new Date() },
      },
    },
  );
  if (!reserved) {
    // A full vault can still review or restore a match without writing bytes.
    if (decision) await checkDecision(ownerId, signature, decision.confirmMatch);
    const account = await User.findById(ownerId).select(
      '+pendingUploads storageQuotaBytes storageUsedBytes',
    );
    if (
      account &&
      account.storageUsedBytes + file.size <=
        Math.min(account.storageQuotaBytes, env.APP_STORAGE_QUOTA_BYTES)
    )
      throw new AppError('Another upload is processing. Retry after it finishes.', 409, { busy: true });
    throw new AppError('Storage quota exceeded', 413);
  }
  // The owner reservation serializes checks with other uploads of these bytes.
  // No storage write has happened yet, so just refund a rejected decision.
  try {
    if (requestKey && (await DocumentModel.exists({ ownerId, requestKeys: requestKey })))
      throw new AppError('This request has already finished. Retry to refresh.', 409, { busy: true });
    if (decision) await checkDecision(ownerId, signature, decision.confirmMatch);
    await assertPrivateBucketAvailable();
  } catch (e) {
    await settleUpload(ownerId, storageKey, file.size, true);
    throw e;
  }
  try {
    await uploadToStorage(file.buffer, file.mimetype, storageKey);
    return {
      storageKey,
      originalFileName: sanitizeOriginalFilename(file.originalname),
      fileSize: file.size,
      mimeType: file.mimetype,
      ...signature,
    };
  } catch (error) {
    await cleanupUpload(ownerId, file.size, storageKey);
    throw error;
  }
}

// Keep recoverable files outside the v1 worker's {isPersonal:true,isDeleted:true}
// selection. Only this explicit owner-scoped state can be restored or purged.
export const personalBin = { isDeleted: true, isPersonal: false, binScope: 'personal' } as const;
export const retentionMs = 30 * 86400000;

function eligibleForCleanup(now: Date) {
  return {
    ...personalBin,
    $or: [
      { purging: true, ownerPurgeRequestedAt: { $type: 'date' } },
      { deletedAt: { $lte: new Date(now.getTime() - retentionMs) }, purgeAt: { $lte: now } },
    ],
  };
}

async function finalizeDeletion(
  ownerId: Types.ObjectId,
  documentId: Types.ObjectId,
  fileSize: number,
): Promise<void> {
  const session = await DocumentModel.startSession();
  try {
    await session.withTransaction(async () => {
      const pendingDocument = await DocumentModel.findOne({
        _id: documentId,
        ownerId,
        ...personalBin,
        purging: true,
      }).session(session);
      if (!pendingDocument) return;

      const quotaUpdate = await User.updateOne(
        { _id: ownerId, storageUsedBytes: { $gte: fileSize } },
        {
          $inc: { storageUsedBytes: -fileSize },
          $pull: { pendingUploads: { key: { $in: history(pendingDocument).map((v) => v.storageKey) } } },
        },
        { session },
      );
      if (quotaUpdate.modifiedCount !== 1) {
        throw new AppError('Document deletion could not be completed', 503);
      }

      await AuditLog.create([{ userId: ownerId, documentId, action: 'Document permanently deleted' }], {
        session,
      });
      await FamilyProfile.updateMany(
        { 'items.documentId': documentId },
        { $unset: { 'items.$[linked].documentId': 1 } },
        { session, arrayFilters: [{ 'linked.documentId': documentId }] },
      );
      await DocumentPermission.deleteMany({ documentId }, { session });
      await Reminder.deleteMany({ documentId }, { session });
      const documentDelete = await DocumentModel.deleteOne(
        { _id: documentId, ownerId, ...personalBin, purging: true },
        { session },
      );
      if (documentDelete.deletedCount !== 1) {
        throw new AppError('Document deletion could not be completed', 503);
      }
    });
  } finally {
    await session.endSession();
  }
}

export class DocumentService {
  public static async upload(
    ownerId: Types.ObjectId,
    file: Express.Multer.File,
    rawMetadata: Record<string, unknown>,
  ): Promise<IDocument> {
    assertStorageConfigured();
    const metadata = parseMetadata(rawMetadata);
    if (metadata.requestKey) {
      const existing = await DocumentModel.findOne({ ownerId, requestKeys: metadata.requestKey });
      if (existing) {
        if (
          existing.isDeleted ||
          !existing.isPersonal ||
          existing.versions[0]?.requestKey !== metadata.requestKey ||
          existing.versions[0].fileChecksum !== sha256Checksum(file.buffer)
        )
          throw new AppError('Upload key has already been used', 409);
        return existing;
      }
    }
    if (
      metadata.profileId &&
      !(await FamilyProfile.exists({
        _id: metadata.profileId,
        ownerId,
        workspaceId: { $in: (await families(ownerId)).map((g) => g._id) },
      }))
    )
      throw new AppError('Profile not found', 404);
    const issueDate = parseDate(metadata.issueDate, 'issue date');
    const expiryDate = parseDate(metadata.expiryDate, 'expiry date');
    if (issueDate && expiryDate && issueDate > expiryDate)
      throw new AppError('Expiry must follow issue date', 400);
    let targetFolderId: Types.ObjectId | null = null;
    if (metadata.folderId && metadata.folderId !== 'root') {
      if (
        !Types.ObjectId.isValid(metadata.folderId) ||
        !(await Folder.exists({ _id: metadata.folderId, ownerId, isDeleted: false }))
      )
        throw new AppError('Folder not found', 404);
      targetFolderId = new Types.ObjectId(metadata.folderId);
    }

    const content = await storedFile(ownerId, file, metadata.requestKey, metadata);
    let doc;
    try {
      doc = await DocumentModel.create({
        profileId: metadata.profileId,
        requestKeys: metadata.requestKey ? [metadata.requestKey] : undefined,
        title: metadata.title,
        category: metadata.category,
        description: metadata.description,
        tags: metadata.tags,
        ownerId,
        folderId: targetFolderId,
        isPersonal: true,
        ...content,
        versions: [
          {
            ...content,
            requestKey: metadata.requestKey,
            uploader: ownerId,
            created: new Date(),
            number: 1,
          },
        ],
        issueDate,
        expiryDate,
      });
    } catch (error) {
      await cleanupUpload(ownerId, file.size, content.storageKey);
      if (error instanceof AppError) throw error;
      throw new AppError('Document upload could not be completed', 503);
    }
    await settleUpload(ownerId, content.storageKey, file.size, false);
    await audit(ownerId, doc._id, 'Document uploaded');
    await syncSchedule(doc);
    return doc;
  }

  public static async list(
    ownerId: Types.ObjectId,
    options: DocumentListOptions = {},
  ): Promise<IDocument[]> {
    assertStorageConfigured();
    const filter: Record<string, any> = {
      ownerId,
      isPersonal: true,
      isDeleted: false,
    };

    if (options.isArchived !== undefined) {
      filter.isArchived = options.isArchived;
    } else {
      filter.isArchived = false;
    }

    if (options.category && options.category !== 'all') {
      filter.category = options.category;
    }

    // Folder filtering:
    if (options.folderId !== undefined && options.folderId !== 'all') {
      if (options.folderId === 'root' || options.folderId === null || options.folderId === '') {
        filter.folderId = null;
      } else if (Types.ObjectId.isValid(options.folderId)) {
        filter.folderId = new Types.ObjectId(options.folderId);
      }
    }

    // Case-insensitive search across title, originalFileName, description, tags
    if (options.search && options.search.trim()) {
      const sanitized = options.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRegex = new RegExp(sanitized, 'i');
      filter.$or = [
        { title: searchRegex },
        { originalFileName: searchRegex },
        { description: searchRegex },
        { tags: searchRegex },
      ];
    }

    let sort: Record<string, 1 | -1> = { createdAt: -1 };
    if (options.sortBy === 'name_asc') sort = { title: 1 };
    else if (options.sortBy === 'name_desc') sort = { title: -1 };
    else if (options.sortBy === 'expiry_asc') sort = { expiryDate: 1 };

    return DocumentModel.find(filter).sort(sort).exec();
  }

  public static async get(ownerId: Types.ObjectId, id: string): Promise<IDocument> {
    assertStorageConfigured();
    if (!Types.ObjectId.isValid(id)) {
      throw new AppError('Document not found', 404);
    }
    return (await authorize(ownerId, id)).doc;
  }

  public static async getStats(ownerId: Types.ObjectId) {
    assertStorageConfigured();
    const baseFilter = { ownerId, isPersonal: true, isDeleted: false, isArchived: false };
    const totalDocuments = await DocumentModel.countDocuments(baseFilter);

    const now = new Date();
    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const expiringSoon = await DocumentModel.countDocuments({
      ...baseFilter,
      expiryDate: { $gt: now, $lte: in30Days },
    });

    const expired = await DocumentModel.countDocuments({
      ...baseFilter,
      expiryDate: { $lte: now },
    });

    const recentDocuments = await DocumentModel.find(baseFilter).sort({ createdAt: -1 }).limit(5).exec();

    const upcomingExpirations = await DocumentModel.find({
      ...baseFilter,
      expiryDate: { $gt: now },
    })
      .sort({ expiryDate: 1 })
      .limit(5)
      .exec();

    const activeReminders = await Reminder.countDocuments({ userId: ownerId, status: 'active' });
    const memberships = (await families(ownerId)).map((w) => w._id);
    const familyMembersCount = (
      await WorkspaceMember.distinct('userId', { workspaceId: { $in: memberships } })
    ).length;
    const user = await User.findById(ownerId).select('storageUsedBytes storageQuotaBytes');

    return {
      totalDocuments,
      expiringSoon,
      expired,
      activeReminders,
      familyMembersCount,
      storageUsedBytes: user?.storageUsedBytes || 0,
      storageQuotaBytes: Math.min(
        user?.storageQuotaBytes ?? env.APP_STORAGE_QUOTA_BYTES,
        env.APP_STORAGE_QUOTA_BYTES,
      ),
      recentDocuments,
      upcomingExpirations,
    };
  }

  public static async getPreview(ownerId: Types.ObjectId, id: string) {
    const document = await this.get(ownerId, id);
    const signedUrl = await getSignedDownloadUrl(document.storageKey, 120);

    await audit(ownerId, document._id, 'Preview URL issued');
    const isPdf = document.mimeType === 'application/pdf';
    const isImage = document.mimeType.startsWith('image/');
    const isPreviewable = isPdf || isImage;

    return {
      url: signedUrl,
      expiresIn: 120,
      fileName: document.originalFileName,
      mimeType: document.mimeType,
      fileSize: document.fileSize,
      isPreviewable,
    };
  }

  public static async move(
    ownerId: Types.ObjectId,
    id: string,
    folderId: string | null,
  ): Promise<IDocument> {
    const { doc: document } = await authorize(ownerId, id, 'owner');
    let targetFolderId: Types.ObjectId | null = null;

    if (folderId !== null && typeof folderId !== 'string') throw new AppError('Invalid folder', 400);
    if (folderId && folderId !== 'root') {
      if (!Types.ObjectId.isValid(folderId)) {
        throw new AppError('Invalid target folder ID', 400);
      }
      const { Folder } = await import('../models/Folder.js');
      const folder = await Folder.findOne({ _id: folderId, ownerId, isDeleted: false });
      if (!folder) throw new AppError('Target folder not found', 404);
      targetFolderId = folder._id as Types.ObjectId;
    }

    const moved = await DocumentModel.findOneAndUpdate(
      { _id: id, ownerId, isDeleted: false, __v: document.__v },
      { folderId: targetFolderId, $inc: { __v: 1 } },
      { new: true },
    );
    if (!moved) throw new AppError('Document changed', 409);
    await audit(ownerId, document._id, 'Document moved');
    return moved;
  }

  public static async getDownloadUrl(ownerId: Types.ObjectId, id: string): Promise<string> {
    const document = await this.get(ownerId, id);
    const url = await getSignedDownloadUrl(document.storageKey, SIGNED_URL_EXPIRY_SECONDS);
    await audit(ownerId, document._id, 'Download URL issued');
    return url;
  }

  public static async delete(ownerId: Types.ObjectId, id: string) {
    if (!Types.ObjectId.isValid(id)) throw new AppError('Document not found', 404);
    const deletedAt = new Date();
    const doc = await DocumentModel.findOneAndUpdate(
      { _id: id, ownerId, isPersonal: true, isDeleted: false },
      {
        ...personalBin,
        deletedAt,
        deletedBy: ownerId,
        $inc: { __v: 1 },
        purgeAt: new Date(deletedAt.getTime() + retentionMs),
      },
    );
    if (!doc) throw new AppError('Document not found', 404);
    await syncSchedule({ ...doc.toObject(), isDeleted: true });
    await audit(ownerId, doc._id, 'Moved to recycle bin');
  }

  public static async restore(ownerId: Types.ObjectId, id: string) {
    const filter = {
      _id: id,
      ownerId,
      ...personalBin,
      purging: { $ne: true },
      purgeAt: { $gt: new Date() },
    };
    const old = await DocumentModel.findOne(filter);
    if (!old) throw new AppError('Unavailable for recovery', 409);
    const folderId =
      old.folderId && (await Folder.exists({ _id: old.folderId, ownerId, isDeleted: false }))
        ? old.folderId
        : null;
    const doc = await DocumentModel.findOneAndUpdate(
      filter,
      {
        isDeleted: false,
        isPersonal: true,
        folderId,
        $inc: { __v: 1 },
        $unset: {
          binScope: 1,
          ownerPurgeRequestedAt: 1,
          purging: 1,
          deletedAt: 1,
          deletedBy: 1,
          purgeAt: 1,
        },
      },
      { new: true },
    );
    if (!doc) throw new AppError('Already restored or being purged', 409);
    await syncSchedule(doc);
    await audit(ownerId, doc._id, 'Document restored');
  }

  public static async purge(ownerId: Types.ObjectId, id: string, automatic = false) {
    const doc = await DocumentModel.findOneAndUpdate(
      {
        _id: id,
        ownerId,
        ...(automatic ? eligibleForCleanup(new Date()) : { ...personalBin, purgeAt: { $type: 'date' } }),
      },
      { purging: true, ...(!automatic ? { ownerPurgeRequestedAt: new Date() } : {}) },
      { new: true },
    );
    if (!doc) throw new AppError('Not in recycle bin', 409);
    const objects = new Map(history(doc).map((v) => [v.storageKey, v.fileSize]));
    for (const key of objects.keys()) await deleteFromStorage(key);
    try {
      await finalizeDeletion(
        ownerId,
        doc._id,
        [...objects.values()].reduce((s, n) => s + n, 0),
      );
    } catch {
      throw new AppError('Storage cleanup pending reconciliation', 503);
    }
  }

  public static async reconcilePendingDeletions() {
    await reconcileUploads();
    const pending = await DocumentModel.find(eligibleForCleanup(new Date()))
      .sort({ updatedAt: 1 })
      .limit(50);
    for (const doc of pending) {
      try {
        await this.purge(doc.ownerId, doc.id, true);
      } catch {
        console.error('[Documents] Cleanup will retry');
      }
    }
  }
}

export async function appendVersion(
  user: Types.ObjectId,
  id: string,
  options: { notes?: string; expiryDate?: string; restore?: number; requestKey?: string },
  file?: Express.Multer.File,
) {
  const mode = file ? 'edit' : 'owner';
  const { doc } = await authorize(user, id, mode);
  if (options.expiryDate && doc.issueDate && new Date(options.expiryDate) < doc.issueDate)
    throw new AppError('Expiry must follow issue date', 400);
  const versions = history(doc);
  if (file && options.requestKey) {
    const replay = versions.find((v) => v.requestKey === options.requestKey);
    if (replay) {
      if (
        replay.number === 1 ||
        !replay.uploader.equals(user) ||
        replay.fileChecksum !== sha256Checksum(file.buffer)
      )
        throw new AppError('Upload key already used', 409);
      return;
    }
  }
  const previous = versions.find((v) => v.number === options.restore);
  if (!file && !previous) throw new AppError('Version not found', 404);
  if (file && sha256Checksum(file.buffer) === doc.fileChecksum)
    throw new AppError('Identical to current version', 409);
  const content = file ? await storedFile(doc.ownerId, file, options.requestKey) : previous!;
  const { storageKey, originalFileName, fileSize, mimeType, fileChecksum } = content;
  const pointer = {
    visual: content.visual ?? [],
    storageKey,
    originalFileName,
    fileSize,
    mimeType,
    fileChecksum,
  };
  const version = {
    ...pointer,
    requestKey: options.requestKey,
    number: versions.length + 1,
    created: new Date(),
    uploader: user,
    notes: file ? options.notes : 'Restored from version ' + options.restore,
  };
  let updated;
  try {
    await authorize(user, id, mode);
    updated = await DocumentModel.findOneAndUpdate(
      { _id: id, isDeleted: false, __v: doc.__v },
      {
        $set: {
          ...pointer,
          ...(options.requestKey
            ? { requestKeys: [...(doc.requestKeys ?? []), options.requestKey] }
            : {}),
          bands: bands(pointer.visual),
          fingerprintedAt: file || previous?.visual ? new Date() : null,
          versions: [...versions, version],
          ...(options.expiryDate
            ? { expiryDate: new Date(options.expiryDate), renewalDate: new Date() }
            : {}),
        },
        $inc: { __v: 1 },
      },
      { new: true, runValidators: true },
    );
  } catch (error) {
    // An ambiguous write may have committed. Never delete committed content.
    if (file && !(await DocumentModel.exists({ _id: id, 'versions.storageKey': storageKey })))
      await cleanupUpload(doc.ownerId, fileSize, storageKey);
    throw error;
  }
  if (!updated) {
    if (file) await cleanupUpload(doc.ownerId, fileSize, storageKey);
    throw new AppError('Document changed. Reload before retrying.', 409);
  }
  if (file) await settleUpload(doc.ownerId, storageKey, file.size, false);
  await audit(user, doc._id, file ? 'Version uploaded' : 'Version restored');
  if (options.expiryDate) {
    await audit(user, doc._id, 'Document renewed');
    await syncSchedule(updated);
  }
}
