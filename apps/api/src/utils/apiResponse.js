export class ApiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function sendError(res, statusCode, message) {
  return res.status(statusCode).json({ success: false, message });
}

export function sendSuccess(res, data, message, statusCode = 200) {
  return res.status(statusCode).json({ success: true, message, data });
}
