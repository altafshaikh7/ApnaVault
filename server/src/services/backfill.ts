import { DocumentModel } from '../models/Document.js';
import { getSupabaseClient, SUPABASE_BUCKET } from '../config/supabase.js';
import { assertPrivateBucketAvailable } from './storageService.js';
import { fingerprint } from './fingerprint.js';
import { MAX_FILE_SIZE } from '../utils/fileValidator.js';

export async function backfill(apply = false) {
  const filter = { isPersonal: true, isDeleted: false, fingerprintedAt: null };
  const pending = await DocumentModel.countDocuments(filter);
  if (!apply || !pending) return { pending, changed: 0, failed: 0 };
  await assertPrivateBucketAvailable();
  const bucket = getSupabaseClient().storage.from(SUPABASE_BUCKET);
  let changed = 0,
    failed = 0;
  for await (const d of DocumentModel.find(filter).cursor()) {
    try {
      if (d.fileSize > MAX_FILE_SIZE) throw Error();
      const { data, error } = await bucket.download(d.storageKey);
      if (error || !data || data.size !== d.fileSize) throw Error();
      const sig = await fingerprint(Buffer.from(await data.arrayBuffer()), d.mimeType);
      if (d.fileChecksum && sig.fileChecksum !== d.fileChecksum) throw Error();
      const result = await DocumentModel.updateOne(
        { ...filter, _id: d._id, storageKey: d.storageKey, __v: d.__v },
        { $set: sig },
        { timestamps: false },
      );
      changed += result.modifiedCount;
    } catch {
      failed++;
    }
  }
  return { pending, changed, failed };
}
