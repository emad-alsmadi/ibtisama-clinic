import mongoose, { Schema } from 'mongoose';

/**
 * Security-relevant events (SEC-19): who did what to whom, from where. Append-only: the API never
 * updates or deletes these documents. No secrets: never a password, token or reset link.
 */
const auditLogSchema = new Schema(
  {
    at: { type: Date, default: () => new Date(), required: true },
    event: { type: String, required: true }, // e.g. auth.login_failed, patient.notes_updated
    outcome: { type: String, enum: ['success', 'failure'], default: 'success' },
    actor: { type: Schema.Types.ObjectId, ref: 'User' }, // absent for anonymous requests
    actorRoles: [String],
    subject: { type: Schema.Types.ObjectId }, // the user or record acted on
    subjectType: String, // 'User', 'Appointment', ...
    email: String, // the address a login or reset was attempted for
    ip: String,
    requestId: String,
    details: Schema.Types.Mixed,
  },
  { collection: 'audit_logs', versionKey: false }
);

auditLogSchema.index({ at: -1 });
auditLogSchema.index({ event: 1, at: -1 });
auditLogSchema.index({ subject: 1, at: -1 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
