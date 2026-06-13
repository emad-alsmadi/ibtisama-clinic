import mongoose, { Schema } from 'mongoose';

const blockedSlotSchema = new Schema(
  {
    dentist: { type: Schema.Types.ObjectId, ref: 'Dentist', required: true },
    date: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    reason: String,
  },
  { timestamps: true }
);

export const BlockedSlot = mongoose.model('BlockedSlot', blockedSlotSchema);
