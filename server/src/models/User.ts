import mongoose, { Schema, Document as MongooseDocument } from 'mongoose';
import { env } from '../config/env.js';

export interface IUser extends MongooseDocument {
  email: string;
  passwordHash: string;
  name: string;
  phone?: string;
  isEmailVerified: boolean;
  emailVerificationToken?: string;
  emailVerificationExpiresAt?: Date;
  passwordResetToken?: string;
  passwordResetExpiresAt?: Date;
  emailAlerts:boolean;
  appAlerts:boolean;
  intervals:number[];
  timezone: string;
  pendingUploads?:{key:string,size:number,started:Date,checksum?:string,requestKey?:string}[];
  storageUsedBytes: number;
  storageQuotaBytes: number;
  isDeleted: boolean;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>({
  email: {
    type: String,
    required: [true, 'Email address is required'],
    unique: true,
    trim: true,
    lowercase: true,
    match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    index: true,
  },
  passwordHash: {
    type: String,
    required: [true, 'Password hash is required'],
    select: false, // Do not return passwordHash in standard queries
  },
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true,
    maxlength: [100, 'Name cannot exceed 100 characters'],
  },
  phone: { type: String, trim: true },
  isEmailVerified: { type: Boolean, default: false, index: true },
  emailVerificationToken: { type: String, index: true, select: false },
  emailVerificationExpiresAt: { type: Date },
  passwordResetToken: { type: String, index: true, select: false },
  passwordResetExpiresAt: { type: Date },
  emailAlerts:{type:Boolean,default:false},
  appAlerts:{type:Boolean,default:true},
  intervals:{type:[Number],default:[90,60,30,15,7,0]},
  timezone: { type: String, default: 'Asia/Kolkata' },
  pendingUploads:{type:[{_id:false,key:String,size:Number,started:Date,checksum:String,requestKey:String}],select:false,default:undefined},
  storageUsedBytes: { type: Number, default: 0, min: 0 },
  storageQuotaBytes: { type: Number, default: env.APP_STORAGE_QUOTA_BYTES },
  isDeleted: { type: Boolean, default: false, index: true },
  deletedAt: { type: Date },
}, {
  timestamps: true,
});

userSchema.index({'pendingUploads.started':1},{sparse:true});
// Method to safely strip sensitive fields when converting to JSON
userSchema.set('toJSON', {
  transform: (_doc, ret: any) => {
    delete ret.pendingUploads;
    delete ret.passwordHash;
    delete ret.emailVerificationToken;
    delete ret.passwordResetToken;
    delete ret.__v;
    return ret;
  },
});

export const User = mongoose.model<IUser>('User', userSchema);
