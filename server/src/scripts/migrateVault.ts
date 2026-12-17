import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { migrate } from '../services/migration.js';

const apply = process.argv.includes('--apply');
try {
  if (!process.env.MONGODB_URI?.trim()) throw new Error('Explicit database target required');
  await mongoose.connect(env.MONGODB_URI, {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 5000,
  });
  console.log(await migrate(apply));
} catch {
  console.error(
    'Migration failed. Check connectivity, indexes and schema compatibility before retrying.',
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
