import { Types } from 'mongoose';
import { DocumentModel, type IDocument } from '../models/Document.js';
import { DocumentPermission } from '../models/DocumentPermission.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { Workspace } from '../models/Workspace.js';
import { User } from '../models/User.js';
import { Notification } from '../models/Notification.js';
import { AuditLog } from '../models/AuditLog.js';
import { AppError } from '../utils/AppError.js';

type Id = Types.ObjectId;
export const audit = (userId: Id, documentId: Id, action: string) =>
  AuditLog.create({ userId, documentId, action });
export async function families(userId: Id) {
  return Workspace.find({
    _id: { $in: await WorkspaceMember.distinct('workspaceId', { userId }) },
    isArchived: false,
  }).select('name');
}
export async function contacts(userId: Id) {
  const groups = await families(userId);
  const members = await WorkspaceMember.find({
    workspaceId: { $in: groups.map((w) => w._id) },
    userId: { $ne: userId },
  }).populate<{ userId: { _id: Id; name: string; email: string } | null }>({
    path: 'userId',
    select: 'name email',
    match: { isDeleted: false, isEmailVerified: true },
  });
  return members.flatMap((m) =>
    m.userId
      ? [
          {
            id: m.userId._id,
            name: m.userId.name,
            email: m.userId.email,
            workspaceId: m.workspaceId,
            family: groups.find((w) => w._id.equals(m.workspaceId))?.name,
          },
        ]
      : [],
  );
}
// Use membership IDs so leaving and rejoining cannot reactivate a grant.
export async function grants(userId: Id, documentId?: Id) {
  const rows = await DocumentPermission.find({
    ...(documentId ? { documentId } : {}),
    $or: [{ grantedByUserId: userId }, { grantedToUserId: userId }],
    workspaceId: { $ne: null },
    permission: { $in: ['view', 'edit'] },
    $and: [{ $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }],
  });
  if (!rows.length) return [];
  const [members, groups, users, docs] = await Promise.all([
    WorkspaceMember.find({
      _id: { $in: rows.flatMap((g) => [g.senderMembership, g.recipientMembership]) },
    }),
    Workspace.find({ _id: { $in: rows.map((g) => g.workspaceId) }, isArchived: false }),
    User.find({
      _id: { $in: rows.flatMap((g) => [g.grantedByUserId, g.grantedToUserId]) },
      isDeleted: false,
    }).select('name isEmailVerified'),
    DocumentModel.find({
      _id: { $in: rows.map((g) => g.documentId) },
      isDeleted: false,
      isPersonal: true,
    }).select('ownerId title'),
  ]);
  return rows.flatMap((g) => {
    const valid = (id: Id | undefined, user: Id) =>
      members.some(
        (m) => m._id.equals(id) && m.workspaceId.equals(g.workspaceId) && m.userId.equals(user),
      );
    const doc = docs.find((d) => d._id.equals(g.documentId) && d.ownerId.equals(g.grantedByUserId));
    const owner = users.find((u) => u._id.equals(g.grantedByUserId));
    const member = users.find((u) => u._id.equals(g.grantedToUserId) && u.isEmailVerified);
    if (
      !owner ||
      !member ||
      !doc ||
      !groups.some((w) => w._id.equals(g.workspaceId)) ||
      !valid(g.senderMembership, owner._id) ||
      !valid(g.recipientMembership, member._id)
    )
      return [];
    return [
      {
        id: doc._id,
        title: doc.title,
        owner: owner.name,
        member: member.name,
        recipient: member._id,
        incoming: member._id.equals(userId),
        permission: g.permission,
        date: g.createdAt,
        workspaceId: g.workspaceId,
      },
    ];
  });
}
export async function authorize(user: Id, id: string, operation: 'view' | 'edit' | 'owner' = 'view') {
  if (!Types.ObjectId.isValid(id)) throw new AppError('Document not found', 404);
  const doc = await DocumentModel.findOne({ _id: id, isPersonal: true, isDeleted: false });
  if (!doc) throw new AppError('Document not found', 404);
  if (doc.ownerId.equals(user)) return { doc, level: 'owner' };
  const grant = (await grants(user, doc._id)).find((g) => g.incoming);
  if (!grant) throw new AppError('Document not found', 404);
  if (operation === 'owner' || (operation === 'edit' && grant.permission !== 'edit'))
    throw new AppError('Insufficient access', 403);
  return { doc, level: grant.permission };
}
export async function share(
  doc: IDocument,
  recipient: string,
  workspaceId: string,
  permission: 'view' | 'edit' | 'revoke',
) {
  const userId = doc.ownerId;
  const filter = { documentId: doc._id, grantedToUserId: recipient };
  let action = 'Access revoked';
  if (permission === 'revoke') {
    if (
      !(await DocumentPermission.findOneAndDelete({ ...filter, grantedByUserId: userId, workspaceId }))
    )
      return;
  } else {
    const sender = await WorkspaceMember.findOne({ workspaceId, userId });
    const target = await WorkspaceMember.findOne({ workspaceId, userId: recipient });
    if (
      !sender ||
      !target ||
      userId.equals(recipient) ||
      !(await Workspace.exists({ _id: workspaceId, isArchived: false })) ||
      !(await User.exists({ _id: recipient, isDeleted: false, isEmailVerified: true }))
    )
      throw new AppError('Choose a verified family member', 403);
    const old = await DocumentPermission.findOneAndUpdate(
      filter,
      {
        workspaceId,
        permission,
        grantedByUserId: userId,
        senderMembership: sender._id,
        recipientMembership: target._id,
        $unset: { expiresAt: 1 },
      },
      { upsert: true },
    );
    if (
      old?.permission === permission &&
      old.recipientMembership?.equals(target._id) &&
      old.senderMembership?.equals(sender._id) &&
      !old.expiresAt
    )
      return;
    action = old ? 'Permission changed' : 'Document shared';
  }
  await audit(userId, doc._id, action);
  await Notification.create({
    userId: recipient,
    type: 'document_shared',
    title: action,
    message:
      permission === 'revoke'
        ? 'A document is no longer shared with you.'
        : 'You now have ' + permission + ' access to a family document.',
    linkUrl: '/shared',
  });
}
