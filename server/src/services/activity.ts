import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { z } from 'zod';
import type { Types } from 'mongoose';
import { DocumentModel } from '../models/Document.js';
import { User } from '../models/User.js';
import { AuditLog } from '../models/AuditLog.js';
import { families, grants } from './access.js';
import { oid } from '../controllers/endpoint.js';

export async function activity(userId: Types.ObjectId, query: unknown) {
  const { page, actor, document, action, from, to } = z
    .object({
      page: z.coerce.number().int().min(1).max(10000).default(1),
      actor: oid.optional(),
      document: oid.optional(),
      action: z.string().max(80).optional(),
      from: z.iso.date().optional(),
      to: z.iso.date().optional(),
    })
    .parse(query);
  const groups = await families(userId);
  const shared = (await grants(userId)).filter((g) => g.incoming);
  const docs = await DocumentModel.find({
    isPersonal: true,
    $or: [{ ownerId: userId }, { _id: { $in: shared.map((g) => g.id) }, isDeleted: false }],
  }).select('title ownerId');
  const rows = await AuditLog.find({
    $or: [
      { documentId: { $in: docs.filter((d) => d.ownerId.equals(userId)).map((d) => d._id) } },
      ...shared.map((g) => ({
        documentId: g.id,
        createdAt: { $gte: g.date },
        action: {
          $in: [
            'Metadata updated',
            'Version uploaded',
            'Version restored',
            'Document renewed',
            'Preview URL issued',
            'Download URL issued',
            'Version preview URL issued',
            'Version download URL issued',
          ],
        },
      })),
      { workspaceId: { $in: groups.map((w) => w._id) }, documentId: null },
      { userId, action: 'Document permanently deleted' },
    ],
    ...(document ? { documentId: document } : {}),
    ...(actor ? { userId: actor } : {}),
    ...(action ? { action } : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { $gte: new Date(from) } : {}),
            ...(to ? { $lt: new Date(Date.parse(to) + 86400000) } : {}),
          },
        }
      : {}),
  })
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * 20)
    .limit(21);
  const actors = await User.find({ _id: { $in: rows.map((r) => r.userId) } }).select('name');
  const peers = await User.find({
    _id: {
      $in: [
        userId,
        ...docs.map((d) => d.ownerId),
        ...actors.map((a) => a._id),
        ...(await WorkspaceMember.distinct('userId', {
          workspaceId: { $in: groups.map((g) => g._id) },
        })),
      ],
    },
  }).select('name');
  const options = {
    actors: peers.map((a) => ({ id: a.id, name: a.name })),
    documents: docs.map((d) => ({ id: d.id, title: d.title })),
    actions: [
      'Document uploaded',
      'Preview URL issued',
      'Download URL issued',
      'Metadata updated',
      'Document shared',
      'Permission changed',
      'Access revoked',
      'Document moved',
      'Moved to recycle bin',
      'Document restored',
      'Document permanently deleted',
      'Version uploaded',
      'Version restored',
      'Version preview URL issued',
      'Version download URL issued',
      'Member invited',
      'Invitation accepted',
      'Invitation declined',
      'Member removed',
      'Member role changed',
      'Family renamed',
      'Reminder scheduled',
      'Reminder sent',
      'Document renewed',
    ],
  };
  return {
    options,
    more: rows.length > 20,
    events: rows.slice(0, 20).map((r) => ({
      id: r.id,
      actor: actors.find((u) => u._id.equals(r.userId))?.name || 'Former member',
      action: r.action,
      date: r.createdAt,
      title: docs.find((d) => d._id.equals(r.documentId))?.title,
      category: r.documentId ? 'Document' : 'Family',
    })),
  };
}
