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
    medicalNotes: String,
    // SHA-256 of the emailed reset token; the token itself is never stored (SEC-04).
    resetTokenHash: { type: String, select: false, index: { unique: true, sparse: true } },
    resetTokenExpiry: { type: Date, select: false },
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
