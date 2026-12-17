import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { backfill } from '../services/backfill.js';
const apply = process.argv.includes('--apply');
try {
  if (!process.env.MONGODB_URI?.trim()) throw Error();
  await mongoose.connect(env.MONGODB_URI, {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 5000,
  });
  const result = await backfill(apply);
  console.log({ apply, ...result });
  if (result.failed) process.exitCode = 1;
} catch {
  console.error('Backfill stopped. Check the isolated database and private bucket.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
