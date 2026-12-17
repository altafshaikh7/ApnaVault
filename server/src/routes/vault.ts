import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireWorkspaceRole } from '../middleware/authMiddleware.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import { endpoint, oid } from '../controllers/endpoint.js';
import { User } from '../models/User.js';
import { Session } from '../models/Session.js';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { AuditLog } from '../models/AuditLog.js';
import { Notification } from '../models/Notification.js';
import { AppError } from '../utils/AppError.js';
import { PasswordService } from '../services/passwordService.js';
import { passwordPolicySchema } from '../validators/authValidators.js';
import { EmailService } from '../services/emailService.js';
import { env } from '../config/env.js';
import { authorize, contacts, grants, share } from '../services/access.js';
import { DocumentModel } from '../models/Document.js';
import { Folder } from '../models/Folder.js';
import { personalBin, DocumentService, history, appendVersion, metadataSchema } from '../services/documentService.js';
import { receiveDocument } from './documents.js';
import { getSignedDownloadUrl } from '../services/storageService.js';
import { audit } from '../services/access.js';
import { syncSchedule, refreshSchedules } from '../services/reminderService.js';
import { activity } from '../services/activity.js';
import { checklist, changeChecklist } from '../services/checklist.js';

export const vault = Router();
vault.use(requireAuth);
vault.get(
  '/account',
  endpoint(async (userId, req) => {
    const u = req.user!;
    const sessions = await Session.find({
      userId,
      isValid: true,
      expiresAt: { $gt: new Date() },
    }).select('userAgent createdAt');
    return {
      sessions: sessions.map((s) => ({
        id: s.id,
        current: s._id.equals(req.session!._id),
        agent: s.userAgent,
        created: s.createdAt,
      })),
      used: u.storageUsedBytes,
      quota: Math.min(u.storageQuotaBytes, env.APP_STORAGE_QUOTA_BYTES),
      emailAlerts: u.emailAlerts,
      appAlerts: u.appAlerts,
      intervals: u.intervals,
      emailReady: EmailService.isConfigured() && u.isEmailVerified,
    };
  }),
);
vault.delete(
  '/sessions/:id',
  endpoint(async (userId, req) => {
    const id = req.params.id;
    const filter =
      id === 'all' ? {} : { _id: id === 'others' ? { $ne: req.session!._id } : oid.parse(id) };
    await Session.updateMany({ userId, ...filter }, { isValid: false, revokedAt: new Date() });
    return null;
  }),
);
vault.put(
  '/password',
  authLimiter,
  endpoint(async (userId, req) => {
    const { current, password } = z
      .object({ current: z.string().min(1).max(128), password: passwordPolicySchema })
      .parse(req.body);
    const u = await User.findById(userId).select('+passwordHash');
    if (!u || !(await PasswordService.verifyPassword(current, u.passwordHash)))
      throw new AppError('Incorrect current password', 403);
    const hash = await PasswordService.hashPassword(password);
    await User.db.transaction(async (session) => {
      const result = await User.updateOne(
        { _id: userId, passwordHash: u.passwordHash },
        { passwordHash: hash, $unset: { passwordResetToken: 1, passwordResetExpiresAt: 1 } },
        { session },
      );
      if (!result.modifiedCount) throw new AppError('Sign in again', 409);
      await Session.updateMany(
        { userId, _id: { $ne: req.session!._id } },
        { isValid: false, revokedAt: new Date() },
        { session },
      );
      await Notification.create(
        [
          {
            userId,
            type: 'security',
            title: 'Password changed',
            message: 'Other sessions were signed out.',
            linkUrl: '/settings',
          },
        ],
        { session },
      );
    });
    return null;
  }),
);
vault.put(
  '/preferences',
  endpoint(async (userId, req) => {
    const prefs = z
      .object({
        emailAlerts: z.boolean(),
        appAlerts: z.boolean(),
        intervals: z.array(z.number().int().min(0).max(365)).max(20),
      })
      .parse(req.body);
    if (prefs.emailAlerts && (!EmailService.isConfigured() || !req.user!.isEmailVerified))
      throw new AppError('Email requires verification and a configured provider', 400);
    await User.updateOne({ _id: userId }, { ...prefs, intervals: [...new Set(prefs.intervals)] });
    await refreshSchedules(userId);
    return null;
  }),
);
vault.patch(
  '/family/:workspaceId',
  requireWorkspaceRole(['owner']),
  endpoint(async (userId, req) => {
    const workspaceId = oid.parse(req.params.workspaceId);
    const change = z
      .union([
        z.object({ name: z.string().trim().min(1).max(100) }),
        z.object({ member: oid, role: z.enum(['admin', 'viewer', 'member']) }),
      ])
      .parse(req.body);
    if (
      'member' in change &&
      change.role === 'admin' &&
      !(await User.exists({ _id: change.member, isDeleted: false, isEmailVerified: true }))
    )
      throw new AppError('Administrators need a verified email address', 400);
    const result =
      'name' in change
        ? await Workspace.updateOne({ _id: workspaceId, ownerId: userId }, { name: change.name })
        : await WorkspaceMember.updateOne(
            { workspaceId, userId: change.member, role: { $ne: 'owner' } },
            { role: change.role },
          );
    if (!result.matchedCount) throw new AppError('Family or member missing', 404);
    if (result.modifiedCount)
      await AuditLog.create({
        workspaceId,
        userId,
        action: 'name' in change ? 'Family renamed' : 'Member role changed',
      });
    return null;
  }),
);

vault.get(
  '/shared',
  endpoint((user) => grants(user)),
);
vault.get(
  '/share/:id',
  endpoint(async (user, req) => {
    const { doc } = await authorize(user, oid.parse(req.params.id), 'owner');
    return { members: await contacts(user), shares: await grants(user, doc._id) };
  }),
);
vault.put(
  '/share/:id',
  endpoint(async (user, req) => {
    const { doc } = await authorize(user, oid.parse(req.params.id), 'owner');
    const b = z
      .object({ recipient: oid, workspaceId: oid, permission: z.enum(['view', 'edit', 'revoke']) })
      .parse(req.body);
    await share(doc, b.recipient, b.workspaceId, b.permission);
    return null;
  }),
);

vault.get(
  '/bin',
  endpoint(async (ownerId) => {
    const docs = await DocumentModel.find({
      ownerId,
      ...personalBin,
      purgeAt: { $exists: true },
    }).sort({ deletedAt: -1 });
    const folders = await Folder.find({ ownerId, _id: { $in: docs.map((d) => d.folderId) } }).select(
      'name',
    );
    return docs.map((d) => ({
      id: d.id,
      title: d.title,
      size: d.fileSize,
      type: d.mimeType,
      deleted: d.deletedAt,
      purgeAt: d.purgeAt,
      folder: folders.find((f) => f._id.equals(d.folderId))?.name || 'Root',
      purging: d.purging,
      deletedBy: d.deletedBy?.equals(ownerId) ? 'You' : 'Unknown',
    }));
  }),
);
vault.post(
  '/bin/:id',
  endpoint(async (user, req) => {
    const id = oid.parse(req.params.id);
    const action = z.enum(['restore', 'purge']).parse(req.body.action);
    if (action === 'purge') await DocumentService.purge(user, id);
    else await DocumentService.restore(user, id);
    return null;
  }),
);
vault.patch(
  '/metadata/:id',
  endpoint(async (user, req) => {
    const { doc } = await authorize(user, oid.parse(req.params.id), 'edit');
    const b = metadataSchema
      .omit({ folderId: true, profileId:true,requestKey:true,confirmMatch:true })
      .extend({
        issueDate: z.union([z.iso.date(), z.literal('')]),
        expiryDate: z.union([z.iso.date(), z.literal('')]),
        isArchived: z.boolean().optional(),
      })
      .strict()
      .parse(req.body);
    if (b.isArchived !== undefined && !doc.ownerId.equals(user)) throw new AppError('Owner only', 403);
    if (b.issueDate && b.expiryDate && b.issueDate > b.expiryDate)
      throw new AppError('Expiry must follow issue date', 400);
    const updated = await DocumentModel.findOneAndUpdate(
      { _id: doc._id, isDeleted: false, __v: doc.__v },
      {
        $set: { ...b, issueDate: b.issueDate || null, expiryDate: b.expiryDate || null },
        $inc: { __v: 1 },
      },
      { new: true, runValidators: true },
    );
    if (!updated) throw new AppError('Document changed', 409);
    await syncSchedule(updated);
    await audit(user, doc._id, 'Metadata updated');
    return null;
  }),
);
vault.get(
  '/versions/:id',
  endpoint(async (user, req) => {
    const { doc } = await authorize(user, oid.parse(req.params.id));
    const versions = history(doc);
    const people = await User.find({ _id: { $in: versions.map((v) => v.uploader) } }).select('name');
    return versions
      .map((v) => ({
        number: v.number,
        name: v.originalFileName,
        size: v.fileSize,
        created: v.created,
        notes: v.notes,
        by: people.find((p) => p._id.equals(v.uploader))?.name || 'Former user',
      }))
      .reverse();
  }),
);
vault.post(
  '/versions/:id',
  receiveDocument,
  endpoint(async (user, req) => {
    const b = z
      .object({ requestKey:z.uuid().optional(), notes: z.string().trim().max(500).optional(), expiryDate: z.iso.date().optional() })
      .parse(req.body);
    await appendVersion(user, oid.parse(req.params.id), b, req.file);
    return null;
  }),
);
vault.post(
  '/versions/:id/:number',
  endpoint(async (user, req) => {
    const id = oid.parse(req.params.id);
    const number = z.coerce.number().int().positive().parse(req.params.number);
    const action = z.enum(['restore', 'preview', 'download']).parse(req.body.action);
    if (action === 'restore') {
      await appendVersion(user, id, { restore: number });
      return null;
    }
    const { doc } = await authorize(user, id);
    const v = history(doc).find((v) => v.number === number);
    if (!v) throw new AppError('Version not found', 404);
    const url = await getSignedDownloadUrl(v.storageKey);
    await audit(user, doc._id, 'Version ' + action + ' URL issued');
    return { url };
  }),
);

vault.get(
  '/activity',
  endpoint((user, req) => activity(user, req.query)),
);
vault.get(
  '/checklist',
  endpoint((user) => checklist(user)),
);
vault.post(
  '/checklist',
  endpoint((user, req) => changeChecklist(user, req.body)),
);
