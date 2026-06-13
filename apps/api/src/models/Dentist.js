import mongoose, { Schema } from 'mongoose';

const workingDaySchema = new Schema(
  {
    day: { type: Number, required: true, min: 0, max: 6 },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    slotMinutes: { type: Number, default: 30 },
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
    workingDays: [workingDaySchema],
    services: [{ type: Schema.Types.ObjectId, ref: 'Service' }],
  },
  { timestamps: true }
);

export const Dentist = mongoose.model('Dentist', dentistSchema);
