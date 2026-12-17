import mongoose from 'mongoose';
import {env} from '../config/env.js';
import {DocumentService} from '../services/documentService.js';
import {ReminderService} from '../services/reminderService.js';

try {
  if (!process.env.MONGODB_URI?.trim()) throw new Error('Explicit database target required');
  await mongoose.connect(env.MONGODB_URI,{autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:5000});
  await DocumentService.reconcilePendingDeletions();
  console.log(await ReminderService.checkAndGenerateReminders());
} catch {
  console.error('Vault jobs failed. Check database and service configuration.');
  process.exitCode=1;
} finally {
  await mongoose.disconnect();
}
