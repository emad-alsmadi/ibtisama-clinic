import { ApiError } from '../utils/apiResponse.js';

export function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    return res.status(err.statusCode).json({ success: false, message: err.message });
  }

  if (err.name === 'ValidationError') {
    return res.status(400).json({ success: false, message: 'بيانات غير صالحة' });
  }

  if (err.code === 11000) {
    return res.status(409).json({ success: false, message: 'هذا الموعد محجوز بالفعل' });
  }

  console.error(err);
  return res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
}

export function notFound(_req, res) {
  res.status(404).json({ success: false, message: 'المسار غير موجود' });
}
