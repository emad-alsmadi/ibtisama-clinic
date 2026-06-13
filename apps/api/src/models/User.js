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
    resetToken: String,
    resetTokenExpiry: Date,
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
