import { model, Schema } from 'mongoose';
const profile = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true },
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    relationship: { type: String, required: true },
    items: [
      {
        label: { type: String, required: true },
        category: { type: String, required: true },
        na: Boolean,
        documentId: Schema.Types.ObjectId,
      },
    ],
  },
  { timestamps: true, optimisticConcurrency: true },
);
profile.index({ ownerId: 1, workspaceId: 1, name: 1, relationship: 1 }, { unique: true });
export const FamilyProfile = model('FamilyProfile', profile);
