import mongoose, { Schema } from 'mongoose';

const userSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, required: true, trim: true },
    password: { type: String, required: true, select: false },
    roles: {
      type: [String],
      enum: ['patient', 'receptionist', 'admin'],
      default: ['patient'],
    },
    dateOfBirth: Date,
    // Written by the patient on their profile: their own medical history as they report it.
    medicalNotes: String,
    // Written by clinic staff (e.g. a verified allergy). Never returned to patients and never
    // touched by the profile form (BUG-07). Load explicitly with .select('+staffNotes').
    staffNotes: { type: String, select: false },
    staffNotesUpdatedAt: { type: Date, select: false },
    staffNotesUpdatedBy: { type: Schema.Types.ObjectId, ref: 'User', select: false },
    // SHA-256 of the emailed reset token; the token itself is never stored (SEC-04).
    resetTokenHash: { type: String, select: false, index: { unique: true, sparse: true } },
    resetTokenExpiry: { type: Date, select: false },
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
