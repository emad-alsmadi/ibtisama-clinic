export class ApiError extends Error {
  /** `code` is an optional machine-readable reason (e.g. 'invalid_transition') returned with the message. */
  constructor(statusCode, message, code) {
    super(message);
    this.statusCode = statusCode;
    if (code) this.code = code;
  }
}

export function sendError(res, statusCode, message) {
  return res.status(statusCode).json({ success: false, message });
}

export function sendSuccess(res, data, message, statusCode = 200) {
  return res.status(statusCode).json({ success: true, message, data });
}
