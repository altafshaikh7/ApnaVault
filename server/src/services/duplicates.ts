import { z } from 'zod';
import type { Types } from 'mongoose';
import { DocumentModel, type IDocument } from '../models/Document.js';
import { Folder } from '../models/Folder.js';
import { distance } from './fingerprint.js';
import { AppError } from '../utils/AppError.js';

const active = { isPersonal: true, isDeleted: false };
const visible = () => ({
  $or: [
    active,
    {
      isPersonal: false,
      isDeleted: true,
      binScope: 'personal',
      purging: { $ne: true },
      purgeAt: { $gt: new Date() },
    },
  ],
});
type Signature = { fileChecksum?: string; visual?: string[]; bands?: string[] };
function summary(d: IDocument) {
  return {
    id: d.id,
    title: d.title,
    category: d.category,
    fileSize: d.fileSize,
    mimeType: d.mimeType,
    createdAt: d.createdAt,
    folderId: d.folderId,
    inBin: d.isDeleted,
    status: !d.fingerprintedAt ? 'pending' : d.visual?.length ? 'visual' : 'checksum',
  };
}
export async function findMatch(ownerId: Types.ObjectId, s: Signature) {
  const exact = await DocumentModel.findOne({
    ownerId,
    ...visible(),
    fileChecksum: s.fileChecksum,
  }).sort({ isDeleted: 1, _id: 1 });
  if (exact) return { kind: 'Exact duplicate', existing: summary(exact) };
  if (!s.bands?.length) return;
  const candidates = await DocumentModel.find({ ownerId, ...active, bands: { $in: s.bands } })
    .select('-versions')
    .limit(100);
  let best = 11,
    hit;
  for (const doc of candidates) {
    const bits = distance(s.visual, doc.visual);
    if (bits < best) {
      best = bits;
      hit = doc;
    }
  }
  if (hit)
    return {
      kind: best <= 5 ? 'Possible duplicate' : 'Similar document',
      bits: best,
      existing: summary(hit),
    };
}
export async function checkDecision(ownerId: Types.ObjectId, s: Signature, confirm?: string) {
  const match = await findMatch(ownerId, s);
  if (match && match.existing.id !== confirm)
    throw new AppError('Review this match before uploading', 409, match);
}

// Bound expansion per page. Exact groups use the oldest member as anchor, visual
// suggestions are pairs (similarity is not transitive). Search matches either side.
export async function duplicateGroups(ownerId: Types.ObjectId, query: unknown) {
  const { page, q, sort, kind } = z
    .object({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      q: z.string().trim().max(100).default(''),
      sort: z.enum(['date', 'size', 'name']).default('date'),
      kind: z.enum(['all', 'exact', 'visual']).default('all'),
    })
    .parse(query);
  const base = { ownerId, ...active };
  const sortKey = sort === 'size' ? 'fileSize' : sort === 'name' ? 'title' : 'createdAt';
  const filter = q ? { title: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') } : {};
  const docs = await DocumentModel.find({ ...base, ...filter })
    .sort({ [sortKey]: sort === 'name' ? 1 : -1, _id: 1 })
    .skip((page - 1) * 20)
    .limit(21);
  const groups = [],
    seen = new Set<string>();
  for (const d of docs.slice(0, 20)) {
    if (kind !== 'visual' && d.fileChecksum && !seen.has(d.fileChecksum)) {
      const copies = await DocumentModel.find({ ...base, fileChecksum: d.fileChecksum })
        .sort({ _id: 1 })
        .limit(51);
      if (copies.length > 1 && (q || copies[0].id === d.id)) {
        seen.add(d.fileChecksum);
        const items = copies.slice(0, 50);
        const keys = new Map<string, number>();
        for (const item of items.slice(1))
          for (const v of [item, ...item.versions]) keys.set(v.storageKey, v.fileSize);
        for (const v of [items[0], ...items[0].versions]) keys.delete(v.storageKey);
        groups.push({
          kind: 'Exact duplicate',
          items: items.map(summary),
          more: copies.length > 50,
          potential: [...keys.values()].reduce((a, b) => a + b, 0),
        });
      }
    }
    if (kind === 'exact' || !d.bands?.length) continue;
    const others = await DocumentModel.find({
      ...base,
      _id: q ? { $ne: d._id } : { $gt: d._id },
      fileChecksum: { $ne: d.fileChecksum },
      bands: { $in: d.bands },
    })
      .select('-versions')
      .limit(100);
    for (const other of others) {
      const bits = distance(d.visual, other.visual);
      const key = [d.id, other.id].sort().join('/');
      if (bits <= 10 && !seen.has(key)) {
        seen.add(key);
        groups.push({
          kind: bits <= 5 ? 'Possible duplicate' : 'Similar document',
          bits,
          items: [summary(d), summary(other)],
          potential: 0,
        });
      }
    }
  }
  const folders = await Folder.find({
    ownerId,
    isDeleted: false,
    _id: { $in: groups.flatMap((g) => g.items.map((i) => i.folderId).filter(Boolean)) },
  }).select('name');
  return {
    groups,
    folders: folders.map((f) => ({ id: f.id, name: f.name })),
    hasNext: docs.length > 20,
    pending: await DocumentModel.countDocuments({ ...base, fingerprintedAt: null }),
  };
}
