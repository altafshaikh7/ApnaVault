import { z } from 'zod';
import type { Types } from 'mongoose';
import { FamilyProfile } from '../models/FamilyProfile.js';
import { DocumentModel } from '../models/Document.js';
import { AppError } from '../utils/AppError.js';
import { authorize, families, grants } from './access.js';
import { oid } from '../controllers/endpoint.js';

export const templates: Record<string, string[]> = {
  Identity: ['Aadhaar Card', 'PAN Card', 'Voter ID', 'Passport', 'Birth Certificate'],
  Education: [
    '10th Marksheet',
    '12th Marksheet',
    'Degree Certificate',
    'Diploma Certificate',
    'School Leaving Certificate',
  ],
  Medical: ['Health Insurance', 'Medical Records', 'Prescriptions', 'Vaccination Records'],
  Financial: [
    'Bank Documents',
    'Income Tax Returns',
    'Investment Documents',
    'Insurance Policies',
    'Pension Documents',
  ],
  Vehicle: ['Driving Licence', 'Registration Certificate', 'Vehicle Insurance', 'PUC Certificate'],
  Property: [
    'Property Agreement',
    'Property Registration',
    'Property Tax Documents',
    'Electricity Bill',
  ],
};
const label = z.string().trim().min(1).max(80);
const person = z.object({
  name: label,
  relationship: z.enum([
    'Self',
    'Father',
    'Mother',
    'Spouse',
    'Brother',
    'Sister',
    'Son',
    'Daughter',
    'Grandfather',
    'Grandmother',
    'Other',
  ]),
});
const update = z.discriminatedUnion('action', [
  person.extend({ action: z.literal('create'), workspaceId: oid }),
  person.extend({ action: z.literal('rename'), id: oid }),
  z.object({ action: z.literal('add'), id: oid, label, category: label }),
  z.object({ action: z.literal('template'), id: oid, category: label }),
  z.object({
    action: z.literal('item'),
    id: oid,
    item: oid,
    na: z.boolean().optional(),
    remove: z.boolean().optional(),
    document: oid.nullable().optional(),
  }),
]);
export function status(na: boolean, doc?: { expiryDate?: Date }, now = Date.now()) {
  if (na) return 'Not applicable';
  if (!doc) return 'Missing';
  if (!doc.expiryDate) return 'Uploaded';
  const left = doc.expiryDate.getTime() - now;
  return left <= 0 ? 'Expired' : left <= 30 * 86400000 ? 'Expiring soon' : 'Uploaded';
}
export async function checklist(ownerId: Types.ObjectId) {
  const groups = await families(ownerId);
  const profiles = await FamilyProfile.find({ ownerId, workspaceId: { $in: groups.map((w) => w._id) } });
  const shared = (await grants(ownerId)).filter((g) => g.incoming);
  const documents = await DocumentModel.find({
    isDeleted: false,
    isPersonal: true,
    $or: [{ ownerId }, { _id: { $in: shared.map((g) => g.id) } }],
  }).select('title expiryDate');
  return {
    groups,
    templates: Object.keys(templates),
    documents: documents.map((d) => ({ id: d.id, title: d.title })),
    profiles: profiles.map((p) => ({
      id: p.id,
      name: p.name,
      relationship: p.relationship,
      workspaceId: p.workspaceId,
      items: p.items.map((i) => {
        const doc = documents.find((d) => d._id.equals(i.documentId));
        return {
          id: i.id,
          label: i.label,
          category: i.category,
          document: doc?.id,
          status: status(!!i.na, doc),
        };
      }),
    })),
  };
}
export async function changeChecklist(ownerId: Types.ObjectId, raw: unknown) {
  const b = update.parse(raw);
  const groups = await families(ownerId);
  if (b.action === 'create') {
    if (!groups.some((w) => w._id.equals(b.workspaceId))) throw new AppError('Family missing', 404);
    const profile = await FamilyProfile.create({
      ownerId,
      workspaceId: b.workspaceId,
      name: b.name,
      relationship: b.relationship,
    });
    return { id: profile.id };
  }
  const p = await FamilyProfile.findOne({
    _id: b.id,
    ownerId,
    workspaceId: { $in: groups.map((w) => w._id) },
  });
  if (!p) throw new AppError('Profile not found', 404);
  if (b.action === 'rename') {
    p.name = b.name;
    p.relationship = b.relationship;
  } else if (b.action === 'item') {
    const item = p.items.id(b.item);
    if (!item) throw new AppError('Item not found', 404);
    if (b.remove) item.deleteOne();
    else {
      if (b.na !== undefined) item.na = b.na;
      if (b.document !== undefined) {
        item.documentId = b.document ? (await authorize(ownerId, b.document)).doc._id : null;
        item.na = false;
      }
    }
  } else {
    const labels =
      b.action === 'add' ? [b.label] : Object.hasOwn(templates, b.category) ? templates[b.category] : [];
    if (!labels.length) throw new AppError('Unknown template', 400);
    for (const name of labels) {
      if (
        !p.items.some(
          (i) =>
            i.category.toLowerCase() === b.category.toLowerCase() &&
            i.label.toLowerCase() === name.toLowerCase(),
        )
      )
        p.items.push({ label: name, category: b.category });
      else if (b.action === 'add') throw new AppError('Already on checklist', 409);
    }
  }
  await p.save();
  return { id: p.id };
}
