import { Types } from 'mongoose';
import { DocumentModel, type IDocument } from '../models/Document.js';
import { User } from '../models/User.js';
import { Notification } from '../models/Notification.js';
import { Reminder } from '../models/Reminder.js';
import { AppError } from '../utils/AppError.js';
import { audit } from './access.js';
import { EmailService } from './emailService.js';

const day = 86400000;
export function deliveryTime(expiry: Date, days: number, zone: string) {
  const target = Date.parse(expiry.toISOString().slice(0, 10)) - days * day + 9 * 3600000;
  let time = target;
  let format;
  try {
    format = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone.split(' ')[0],
      dateStyle: 'short',
      timeStyle: 'medium',
    });
  } catch {
    format = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'short',
      timeStyle: 'medium',
    });
  }
  for (let i = 0; i < 2; i++) time += target - Date.parse(format.format(time).replace(' ', 'T') + 'Z');
  return new Date(time);
}
type ScheduleDoc = Pick<IDocument, '_id' | 'ownerId' | 'expiryDate' | 'isDeleted' | 'isArchived'>;
export async function syncSchedule(doc: ScheduleDoc, custom?: number, notes?: string) {
  const filter = { documentId: doc._id, userId: doc.ownerId };
  const expiry = doc.expiryDate;
  const user = expiry && !doc.isDeleted && !doc.isArchived ? await User.findById(doc.ownerId) : null;
  const intervals = new Set(user?.intervals ?? []);
  if (custom !== undefined) intervals.add(custom);
  const keys: string[] = [];
  if (expiry && user) {
    for (const old of await Reminder.find({ ...filter, expiry, custom: true }))
      intervals.add(old.daysBefore);
    for (const daysBefore of intervals) {
      const key = doc._id + '-' + expiry.getTime() + '-' + daysBefore;
      keys.push(key);
      const dueDate = deliveryTime(expiry, daysBefore, user.timezone);
      if (dueDate.getTime() < Date.now()) {
        if (custom === daysBefore) throw new AppError('Choose an upcoming reminder date', 400);
        continue;
      }
      const result = await Reminder.updateOne(
        { key },
        {
          $setOnInsert: { ...filter, expiry, daysBefore, dueDate, status: 'active' },
          ...(custom === daysBefore ? { $set: { custom: true, notes } } : {}),
        },
        { upsert: true },
      );
      if (result.upsertedCount) await audit(doc.ownerId, doc._id, 'Reminder scheduled');
      else
        await Reminder.updateOne(
          { key, status: { $in: ['active', 'suspended'] } },
          { dueDate, status: 'active' },
        );
    }
  }
  await Reminder.updateMany(
    { ...filter, key: { $nin: keys }, status: { $in: ['active', 'failed'] } },
    { status: 'suspended' },
  );
}
export async function refreshSchedules(ownerId: Types.ObjectId) {
  for await (const doc of DocumentModel.find({ ownerId, isDeleted: false, expiryDate: { $ne: null } }))
    await syncSchedule(doc);
}

export class ReminderService {
  static async checkAndGenerateReminders() {
    let notificationsCreated = 0,
      documentsChecked = 0;
    for (let i = 0; i < 100; i++) {
      const now = new Date();
      const lease = new Date(Date.now() + 300000);
      const job = await Reminder.findOneAndUpdate(
        {
          key: { $exists: true },
          status: { $in: ['active', 'failed'] },
          dueDate: { $lte: now },
          attempts: { $lt: 6 },
          $or: [{ lease: null }, { lease: { $lte: now } }],
        },
        { $set: { lease } },
        { new: true, sort: { dueDate: 1 } },
      );
      if (!job) break;
      documentsChecked++;
      const claim = { _id: job._id, lease, status: job.status };
      try {
        const doc = await DocumentModel.findOne({
          _id: job.documentId,
          ownerId: job.userId,
          isDeleted: false,
          isArchived: false,
          expiryDate: job.expiry,
        });
        const user = await User.findOne({ _id: job.userId, isDeleted: false });
        if (
          !doc ||
          !user ||
          !doc.expiryDate ||
          (!job.custom && !user.intervals.includes(job.daysBefore)) ||
          now.getTime() - job.dueDate.getTime() >= day
        ) {
          await Reminder.updateOne(claim, { status: 'suspended' });
          continue;
        }
        const date = doc.expiryDate.toISOString().slice(0, 10);
        if (user.appAlerts) {
          const result = await Notification.updateOne(
            { deliveryKey: job.key },
            {
              $setOnInsert: {
                userId: user._id,
                type: 'reminder',
                title: job.daysBefore ? 'Renewal approaching' : 'Expires today',
                message: doc.title + ' expires on ' + date + '. Please renew.',
                linkUrl: '/documents/' + doc.id,
              },
            },
            { upsert: true },
          );
          notificationsCreated += result.upsertedCount;
        }
        if (user.emailAlerts && user.isEmailVerified)
          await EmailService.expiry(
            user.email,
            user.name,
            doc.title,
            doc.category,
            date,
            job.daysBefore,
            job.key!,
          );
        const sent = user.appAlerts || (user.emailAlerts && user.isEmailVerified);
        await Reminder.updateOne(claim, {
          status: sent ? 'completed' : 'dismissed',
          lastNotifiedAt: sent ? now : undefined,
        });
        if (sent) await audit(user._id, doc._id, 'Reminder sent');
      } catch {
        await Reminder.updateOne(claim, {
          $set: { status: 'failed', lease: new Date(Date.now() + 60000 * 2 ** job.attempts) },
          $inc: { attempts: 1 },
        });
      }
    }
    return { documentsChecked, notificationsCreated };
  }

  static async listReminders(userId: Types.ObjectId) {
    const jobs = await Reminder.find({ userId, status: { $ne: 'suspended' } })
      .sort({ dueDate: 1 })
      .populate<{ documentId: { _id: Types.ObjectId; title: string } | null }>({
        path: 'documentId',
        match: { ownerId: userId, isDeleted: false },
        select: 'title',
      });
    return jobs.flatMap((j) =>
      j.documentId
        ? [
            {
              id: j.id,
              documentId: j.documentId._id,
              documentTitle: j.documentId.title,
              dueDate: j.dueDate,
              daysBefore: j.daysBefore,
              status: j.status,
              notes: j.notes,
              createdAt: j.createdAt,
            },
          ]
        : [],
    );
  }

  static async createReminder(
    userId: Types.ObjectId,
    documentId: string,
    daysBefore = 30,
    notes?: string,
  ) {
    if (
      typeof documentId !== 'string' ||
      !Types.ObjectId.isValid(documentId) ||
      !Number.isInteger(daysBefore) ||
      daysBefore < 0 ||
      daysBefore > 365 ||
      (notes !== undefined && (typeof notes !== 'string' || notes.length > 500))
    )
      throw new AppError('Invalid reminder', 400);
    const doc = await DocumentModel.findOne({
      _id: documentId,
      ownerId: userId,
      isArchived: false,
      isDeleted: false,
    });
    if (!doc?.expiryDate) throw new AppError('Choose a document with an expiry date', 400);
    await syncSchedule(doc, daysBefore, notes);
    const saved = await Reminder.findOneAndUpdate(
      {
        documentId,
        userId,
        expiry: doc.expiryDate,
        daysBefore,
        status: { $in: ['active', 'dismissed'] },
      },
      { status: 'active' },
      { new: true },
    );
    if(!saved)throw new AppError('This reminder was already processed',409);
    return saved;
  }
  static async dismissReminder(userId: Types.ObjectId, id: string) {
    if (!Types.ObjectId.isValid(id)) throw new AppError('Invalid reminder', 400);
    const result = await Reminder.findOneAndUpdate(
      { _id: id, userId, status: { $in: ['active', 'failed'] } },
      { status: 'dismissed' },
      { new: true },
    );
    if (!result) throw new AppError('Reminder not found', 404);
    return result;
  }
}
