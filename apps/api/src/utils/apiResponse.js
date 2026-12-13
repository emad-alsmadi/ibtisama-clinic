export class ApiError extends Error {
  /**
   * `code` is an optional machine-readable reason (e.g. 'invalid_transition'); `details` an optional
   * list of per-field problems ({ in, field, message }), returned as `errors`.
   */
  constructor(statusCode, message, code, details) {
    super(message);
    this.statusCode = statusCode;
    if (code) this.code = code;
    if (details) this.details = details;
  }
}

export function sendError(res, statusCode, message) {
  return res.status(statusCode).json({ success: false, message });
}

export function sendSuccess(res, data, message, statusCode = 200) {
  return res.status(statusCode).json({ success: true, message, data });
}
