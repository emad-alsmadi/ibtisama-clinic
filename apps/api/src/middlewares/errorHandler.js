import { ApiError } from '../utils/apiResponse.js';
import { logger } from '../infra/logger.js';

export function errorHandler(err, req, res, _next) {
  if (err instanceof ApiError) {
    const body = { success: false, message: err.message };
    if (err.code) body.code = err.code;
    if (err.details) body.details = err.details;
    return res.status(err.statusCode).json(body);
  }

  if (err.name === 'ValidationError') {
    return res.status(400).json({ success: false, message: 'بيانات غير صالحة' });
  }

  if (err.code === 11000) {
    // Only the appointments index means "slot taken"; other duplicates (email, slug) get a neutral message.
    const slotTaken = err.keyPattern?.dentist && err.keyPattern?.startTime;
    return res.status(409).json({
      success: false,
      message: slotTaken ? 'هذا الموعد محجوز بالفعل' : 'القيمة مستخدمة مسبقاً',
      code: slotTaken ? 'slot_taken' : 'duplicate',
    });
  }

  (req.log ?? logger).error({ err }, 'unhandled error');
  return res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
}

export function notFound(_req, res) {
  res.status(404).json({ success: false, message: 'المسار غير موجود' });
}
