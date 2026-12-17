import { User } from '../models/User.js';
import { Folder } from '../models/Folder.js';
import { DocumentModel } from '../models/Document.js';
import { DocumentPermission } from '../models/DocumentPermission.js';
import { FamilyProfile } from '../models/FamilyProfile.js';
import { Reminder } from '../models/Reminder.js';
import { Notification } from '../models/Notification.js';
import { AuditLog } from '../models/AuditLog.js';
import { personalBin, history, retentionMs } from './documentService.js';
import { syncSchedule } from './reminderService.js';

export async function migrate(apply = false) {
  const counts = {
    apply,
    initialVersions: 0,
    legacyTombstones: 0,
    binUpgrades: 0,
    expirySchedules: 0,
    unboundGrants: await DocumentPermission.countDocuments({
      $or: [{ workspaceId: null }, { senderMembership: null }, { recipientMembership: null }],
    }),
    legacyAdmin: await DocumentPermission.countDocuments({ permission: 'admin' }),
  };
  if (apply) {
    await User.createIndexes();
    await Folder.createIndexes();
    await DocumentModel.createIndexes();
    await DocumentPermission.createIndexes();
    await Reminder.createIndexes();
    await Notification.createIndexes();
    await FamilyProfile.createIndexes();
    await AuditLog.createIndexes();
    await DocumentModel.updateMany(
      { isDeleted: { $exists: false } },
      { $set: { isDeleted: false } },
      { timestamps: false },
    );
    // Legacy grants are never bound to new memberships by guessing a family.
    await DocumentPermission.updateMany(
      { permission: 'admin' },
      { $set: { permission: 'view' }, $unset: { senderMembership: 1, recipientMembership: 1 } },
    );
  }
  for await (const doc of DocumentModel.find({})) {
    if (doc.isDeleted && doc.binScope !== 'personal') {
      if (!doc.isPersonal || !doc.deletedAt || !doc.purgeAt || !doc.deletedBy?.equals(doc.ownerId)) {
        counts.legacyTombstones++;
        continue;
      }
      counts.binUpgrades++;
      if(apply) await DocumentModel.updateOne(
        {_id:doc._id,isDeleted:true,isPersonal:true,deletedAt:doc.deletedAt},
        {$set:personalBin,$max:{purgeAt:new Date(doc.deletedAt.getTime()+retentionMs)}},
        {timestamps:false});
    }
    if (!doc.versions?.length) {
      counts.initialVersions++;
      if (apply)
        await DocumentModel.updateOne(
          { _id: doc._id, 'versions.0': { $exists: false } },
          { $set: { versions: history(doc) } },
          { timestamps: false },
        );
    }
    if (doc.expiryDate) counts.expirySchedules++;
    if (apply) await syncSchedule(doc);
  }
  return counts;
}
