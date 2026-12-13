import mongoose, { Schema } from 'mongoose';
import { parseTime, SLOT_MINUTES, TIME_PATTERN } from '../utils/slots.js';

const workingDaySchema = new Schema(
  {
    day: { type: Number, required: true, min: 0, max: 6 },
    startTime: { type: String, required: true, match: TIME_PATTERN },
    endTime: {
      type: String,
      required: true,
      match: TIME_PATTERN,
      validate: {
        validator(endTime) {
          return !TIME_PATTERN.test(this.startTime ?? '') || parseTime(endTime) > parseTime(this.startTime);
        },
        message: 'endTime must be after startTime',
      },
    },
    slotMinutes: { type: Number, default: 30, enum: SLOT_MINUTES },
  },
  { _id: false }
);

const dentistSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true },
    specialty: { type: String, required: true },
    bio: { type: String, required: true },
    avatarUrl: { type: String, default: '' },
    yearsExperience: { type: Number, default: 0 },
    rating: { type: Number, default: 4.5, min: 0, max: 5 },
    isActive: { type: Boolean, default: true },
    workingDays: {
      type: [workingDaySchema],
      validate: {
        validator: (days) => new Set(days.map((d) => d.day)).size === days.length,
        message: 'each day may appear only once in workingDays',
      },
    },
    services: [{ type: Schema.Types.ObjectId, ref: 'Service' }],
    // Incremented by every booking: writing this document serialises bookings for one dentist (BUG-02).
    bookingSeq: { type: Number, default: 0, select: false },
  },
  { timestamps: true }
);

export const Dentist = mongoose.model('Dentist', dentistSchema);
