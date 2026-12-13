import mongoose, { Schema } from 'mongoose';
import { ACTIVE_STATUSES } from '../domain/appointmentStatus.js';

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

// A slot start is unique only among appointments that hold it, so a cancelled slot can be booked
// again (BUG-01). Existing databases get these indexes from scripts/migrate-indexes-2026-12.js.
appointmentSchema.index(
  { dentist: 1, date: 1, startTime: 1 },
  { unique: true, name: 'uniq_active_slot', partialFilterExpression: { status: { $in: [...ACTIVE_STATUSES] } } }
);
appointmentSchema.index({ patient: 1, date: -1, startTime: -1 }, { name: 'patient_history' });
appointmentSchema.index({ date: 1, startTime: 1 }, { name: 'by_date' });

export const Appointment = mongoose.model('Appointment', appointmentSchema);
