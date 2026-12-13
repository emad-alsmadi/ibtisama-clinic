// Every error leaves the API in one shape (P1-04, API-03): RFC 9457 problem details, plus the
// `success` and `message` fields the existing clients read.
//
//   HTTP/1.1 409  Content-Type: application/problem+json
//   { "type": "urn:ibtisama:problem:slug_taken", "title": "تعارض", "status": 409,
//     "code": "slug_taken", "detail": "…", "message": "…", "success": false,
//     "requestId": "…", "errors": [ { "in": "body", "field": "slug", "message": "…" } ] }
//
// `code` is stable and meant for programs; `detail`/`message` are Arabic text for people.
import mongoose from 'mongoose';
import { ApiError } from '../utils/apiResponse.js';
import { logger } from '../infra/logger.js';

const TITLES = {
  400: ['طلب غير صالح', 'bad_request'],
  401: ['غير مسجل الدخول', 'unauthenticated'],
  403: ['غير مسموح', 'forbidden'],
  404: ['غير موجود', 'not_found'],
  409: ['تعارض', 'conflict'],
  413: ['الطلب كبير جداً', 'payload_too_large'],
  415: ['نوع المحتوى غير مدعوم', 'unsupported_media_type'],
  422: ['لا يمكن تنفيذ الطلب', 'unprocessable'],
  429: ['طلبات كثيرة', 'too_many_requests'],
  500: ['خطأ في الخادم', 'internal_error'],
};

/** Which unique index a duplicate-key error came from (BUG-14). */
const DUPLICATE_KEYS = [
  { fields: ['dentist', 'startTime'], code: 'slot_taken', message: 'هذا الموعد محجوز بالفعل' },
  { fields: ['slug'], code: 'slug_taken', message: 'هذا المعرّف (slug) مستخدم لخدمة أخرى' },
  { fields: ['email'], code: 'email_taken', message: 'البريد الإلكتروني مسجل مسبقاً' },
];

/** Turns any thrown value into { status, code, message, errors?, expose }. */
export function toProblem(err) {
  if (err instanceof ApiError) {
    return { status: err.statusCode, code: err.code, message: err.message, errors: err.details };
  }

  // body-parser (express.json) errors carry a `type`.
  switch (err?.type) {
    case 'entity.parse.failed':
      return { status: 400, code: 'invalid_json', message: 'جسم الطلب ليس JSON صالحاً' };
    case 'entity.too.large':
      return { status: 413, code: 'payload_too_large', message: 'حجم الطلب أكبر من المسموح' };
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return { status: 415, code: 'unsupported_media_type', message: 'ترميز الطلب غير مدعوم' };
    default:
  }

  if (err instanceof mongoose.Error.CastError) {
    return { status: 400, code: 'invalid_id', message: 'معرّف غير صالح' };
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(err.errors).map((e) => ({ in: 'body', field: e.path, message: e.message }));
    return { status: 400, code: 'validation_failed', message: 'بيانات غير صالحة', errors };
  }
  if (err?.code === 11000) {
    const keys = Object.keys(err.keyPattern ?? err.keyValue ?? {});
    const match = DUPLICATE_KEYS.find((d) => d.fields.every((f) => keys.includes(f)));
    return match
      ? { status: 409, code: match.code, message: match.message }
      : { status: 409, code: 'duplicate', message: 'القيمة مستخدمة مسبقاً' };
  }

  return { status: 500, code: 'internal_error', message: 'حدث خطأ في الخادم', unexpected: true };
}

export function sendProblem(req, res, { status, code, message, errors }) {
  const [title, defaultCode] = TITLES[status] ?? TITLES[status >= 500 ? 500 : 400];
  const finalCode = code ?? defaultCode;
  const body = {
    type: `urn:ibtisama:problem:${finalCode}`,
    title,
    status,
    code: finalCode,
    detail: message,
    requestId: req.id,
    success: false,
    message,
  };
  if (errors?.length) body.errors = errors;
  res.status(status).type('application/problem+json').send(JSON.stringify(body));
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const problem = toProblem(err);
  if (problem.unexpected) (req.log ?? logger).error({ err }, 'unhandled error');
  else if (problem.status >= 500) (req.log ?? logger).error({ err }, problem.code);
  return sendProblem(req, res, problem);
}

export function notFound(req, res) {
  sendProblem(req, res, { status: 404, code: 'route_not_found', message: 'المسار غير موجود' });
}
