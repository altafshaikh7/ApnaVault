import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';
import { getSupabaseClient, SUPABASE_BUCKET } from '../config/supabase.js';
import { EmailService } from '../services/emailService.js';

async function probe(name: string, check: () => Promise<void>) {
  try {
    await check();
    console.log('PASS', name);
  } catch {
    console.error('FAILED', name);
    process.exitCode = 1;
  }
}
await probe('MongoDB ping and transaction-capable topology', async () => {
  try {
    if (!process.env.MONGODB_URI) throw Error();
    await mongoose.connect(env.MONGODB_URI, {
      autoCreate: false,
      autoIndex: false,
      serverSelectionTimeoutMS: 6000,
    });
    const db = mongoose.connection.db!;
    await db.command({ ping: 1 });
    const hello = await db.command({ hello: 1 });
    if (!hello.setName && hello.msg !== 'isdbgrid') throw Error();
  } finally {
    await mongoose.disconnect();
  }
});
await probe('Private Supabase bucket', async () => {
  const { data, error } = await getSupabaseClient().storage.getBucket(SUPABASE_BUCKET);
  if (error || data?.public !== false) throw Error();
});
if (process.argv.includes('--send-test')) {
  await probe('Resend API acceptance only', async () => {
    const recipient = z.string().email().parse(process.env.VAULT_TEST_RECIPIENT);
    if (!EmailService.isConfigured()) throw Error();
    await EmailService.expiry(
      recipient,
      'Test',
      'Synthetic reminder',
      'Test',
      new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      7,
      randomUUID(),
    );
  });
} else
  console.log(
    'SKIP email delivery. Credential format check',
    EmailService.isConfigured() ? 'passed' : 'failed',
  );
