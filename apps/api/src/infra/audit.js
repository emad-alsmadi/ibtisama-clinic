import { AuditLog } from '../models/AuditLog.js';
import { logger } from './logger.js';

/**
 * Records a security event. It never fails the request: if the write fails, the event still
 * reaches the log, with an error. Awaited, so the row exists by the time the response is sent.
 *
 * @param req      the Express request (for actor, IP and request id), or null outside a request
 * @param event    dotted name, e.g. 'auth.login_failed'
 * @param fields   { outcome, subject, subjectType, email, details, actor, actorRoles }
 */
export async function audit(req, event, fields = {}) {
  const entry = {
    event,
    outcome: fields.outcome ?? 'success',
    actor: fields.actor ?? req?.user?.userId,
    actorRoles: fields.actorRoles ?? req?.user?.roles,
    subject: fields.subject,
    subjectType: fields.subjectType,
    email: typeof fields.email === 'string' ? fields.email.slice(0, 254).toLowerCase() : undefined,
    ip: req?.ip,
    requestId: req?.id,
    details: fields.details,
  };
  (req?.log ?? logger).info({ audit: entry }, `audit ${event}`);
  try {
    await AuditLog.create(entry);
  } catch (err) {
    (req?.log ?? logger).error({ err, event }, 'audit log write failed');
  }
}
