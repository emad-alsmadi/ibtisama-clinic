import { verifyToken } from '../utils/jwt.js';
import { ApiError } from '../utils/apiResponse.js';
import { hasPermission } from '../config/permissions.js';

export function authenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  const cookieToken = req.cookies?.token;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : cookieToken;

  if (!token) {
    return next(new ApiError(401, 'يجب تسجيل الدخول للوصول إلى هذا المورد'));
  }

  try {
    req.user = verifyToken(token);
    next();
  } catch {
    next(new ApiError(401, 'رمز الدخول غير صالح أو منتهي الصلاحية', 'invalid_token'));
  }
}

export function optionalAuth(req, _res, next) {
  const authHeader = req.headers.authorization;
  const cookieToken = req.cookies?.token;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : cookieToken;

  if (token) {
    try {
      req.user = verifyToken(token);
    } catch {
      // ignore invalid token
    }
  }
  next();
}

export function authorize(...permissions) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'يجب تسجيل الدخول'));
    }

    const allowed = permissions.some((p) => hasPermission(req.user.roles, p));
    if (!allowed) {
      return next(new ApiError(403, 'ليس لديك صلاحية للقيام بهذا الإجراء'));
    }
    next();
  };
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'يجب تسجيل الدخول'));
    }
    const hasRole = req.user.roles.some((r) => roles.includes(r));
    if (!hasRole) {
      return next(new ApiError(403, 'ليس لديك صلاحية للوصول'));
    }
    next();
  };
}
