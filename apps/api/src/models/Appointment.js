import mongoose, { Schema } from 'mongoose';

const appointmentSchema = new Schema(
  {
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    dentist: { type: Schema.Types.ObjectId, ref: 'Dentist', required: true },
    service: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
    date: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'completed', 'cancelled', 'no_show'],
      default: 'pending',
    },
    notes: String,
    adminNotes: String,
    cancellationReason: String,
    confirmedAt: Date,
    cancelledAt: Date,
  },
  { timestamps: true }
);

appointmentSchema.index({ dentist: 1, date: 1, startTime: 1 }, { unique: true });

export const Appointment = mongoose.model('Appointment', appointmentSchema);
