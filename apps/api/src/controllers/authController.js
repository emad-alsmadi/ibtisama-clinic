import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import asyncHandler from 'express-async-handler';
import Joi from 'joi';
import { User } from '../models/User.js';
import { config } from '../config/env.js';
import { signToken, newResetToken, hashResetToken } from '../utils/jwt.js';
import { ApiError, sendSuccess } from '../utils/apiResponse.js';
import { sendPasswordResetEmail } from '../utils/email.js';
import { audit } from '../infra/audit.js';

// Query operators written here are trusted; sanitizeFilter turns any other `$` key into a literal.
const { trusted } = mongoose;

const registerSchema = Joi.object({
  fullName: Joi.string().min(2).required().messages({
    'string.min': 'الاسم يجب أن يكون حرفين على الأقل',
    'any.required': 'الاسم الكامل مطلوب',
  }),
  email: Joi.string().email().required().messages({
    'string.email': 'البريد الإلكتروني غير صالح',
    'any.required': 'البريد الإلكتروني مطلوب',
  }),
  phone: Joi.string().min(9).required().messages({
    'string.min': 'رقم الهاتف غير صالح',
    'any.required': 'رقم الهاتف مطلوب',
  }),
  password: Joi.string().min(6).required().messages({
    'string.min': 'كلمة المرور يجب أن تكون 6 أحرف على الأقل',
    'any.required': 'كلمة المرور مطلوبة',
  }),
});

const loginSchema = Joi.object({
  email: Joi.string().email().required().messages({
    'string.email': 'البريد الإلكتروني غير صالح',
    'any.required': 'البريد الإلكتروني مطلوب',
  }),
  password: Joi.string().required().messages({ 'any.required': 'كلمة المرور مطلوبة' }),
});

function sanitizeUser(user) {
  return {
    id: user._id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    roles: user.roles,
    dateOfBirth: user.dateOfBirth,
    medicalNotes: user.medicalNotes,
    createdAt: user.createdAt,
  };
}

export const register = asyncHandler(async (req, res) => {
  const { error, value } = registerSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const exists = await User.findOne({ email: value.email });
  if (exists) throw new ApiError(409, 'البريد الإلكتروني مسجل مسبقاً');

  const hashed = await bcrypt.hash(value.password, 12);
  const user = await User.create({ ...value, password: hashed, roles: ['patient'] });
  await audit(req, 'auth.registered', { actor: user._id, actorRoles: user.roles, subject: user._id, subjectType: 'User' });
  const token = signToken({ userId: user._id.toString(), roles: user.roles });

  res.cookie('token', token, {
    httpOnly: true,
    secure: config().production,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  sendSuccess(res, { user: sanitizeUser(user), token }, 'تم إنشاء الحساب بنجاح', 201);
});

export const login = asyncHandler(async (req, res) => {
  const { error, value } = loginSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const user = await User.findOne({ email: value.email }).select('+password');
  if (!user) {
    await audit(req, 'auth.login_failed', { outcome: 'failure', email: value.email, details: { reason: 'unknown_email' } });
    throw new ApiError(401, 'البريد الإلكتروني أو كلمة المرور غير صحيحة');
  }

  const valid = await bcrypt.compare(value.password, user.password);
  if (!valid) {
    await audit(req, 'auth.login_failed', {
      outcome: 'failure',
      email: value.email,
      subject: user._id,
      subjectType: 'User',
      details: { reason: 'bad_password' },
    });
    throw new ApiError(401, 'البريد الإلكتروني أو كلمة المرور غير صحيحة');
  }
  await audit(req, 'auth.login_succeeded', { actor: user._id, actorRoles: user.roles, email: value.email });

  const token = signToken({ userId: user._id.toString(), roles: user.roles });

  res.cookie('token', token, {
    httpOnly: true,
    secure: config().production,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  sendSuccess(res, { user: sanitizeUser(user), token }, 'تم تسجيل الدخول بنجاح');
});

export const logout = asyncHandler(async (_req, res) => {
  res.clearCookie('token');
  sendSuccess(res, null, 'تم تسجيل الخروج بنجاح');
});

export const getProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.userId);
  if (!user) throw new ApiError(404, 'المستخدم غير موجود');
  sendSuccess(res, sanitizeUser(user));
});

export const updateProfile = asyncHandler(async (req, res) => {
  const schema = Joi.object({
    fullName: Joi.string().min(2),
    phone: Joi.string().min(9),
    dateOfBirth: Joi.date().allow(null),
    medicalNotes: Joi.string().allow('', null),
  });

  const { error, value } = schema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const user = await User.findByIdAndUpdate(req.user.userId, value, { new: true });
  if (!user) throw new ApiError(404, 'المستخدم غير موجود');
  await audit(req, 'user.profile_updated', { subject: user._id, subjectType: 'User', details: { fields: Object.keys(value) } });
  sendSuccess(res, sanitizeUser(user), 'تم تحديث الملف الشخصي');
});

const forgotPasswordSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required().messages({
    'string.email': 'البريد الإلكتروني غير صالح',
    'any.required': 'البريد الإلكتروني مطلوب',
  }),
});

// The same status and body whether or not the address has an account (SEC-03, SEC-12).
const FORGOT_PASSWORD_REPLY = 'إذا كان البريد مسجلاً، ستصلك رسالة إعادة التعيين';

export const forgotPassword = asyncHandler(async (req, res) => {
  const { error, value } = forgotPasswordSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const user = await User.findOne({ email: value.email });
  if (user) {
    const { token, hash, expiresAt } = newResetToken();
    user.resetTokenHash = hash;
    user.resetTokenExpiry = expiresAt;
    await user.save();

    // The token travels only in the emailed link; the user id is no longer part of it.
    // Not awaited: a slow or failing mail server must not change the reply, or the reply
    // would reveal which addresses have accounts.
    const resetUrl = `${config().clientUrl}/reset-password?token=${token}`;
    sendPasswordResetEmail(user.email, resetUrl).catch((err) => {
      req.log.error({ err: { message: err.message, code: err.code } }, 'password reset email failed');
    });
  }
  await audit(req, 'auth.password_reset_requested', {
    email: value.email,
    subject: user?._id,
    subjectType: user ? 'User' : undefined,
    details: { accountExists: Boolean(user) },
  });

  sendSuccess(res, null, FORGOT_PASSWORD_REPLY, 202);
});

const resetPasswordSchema = Joi.object({
  token: Joi.string().pattern(/^[A-Za-z0-9_-]{43}$/).required(),
  password: Joi.string().min(6).required().messages({
    'string.min': 'كلمة المرور يجب أن تكون 6 أحرف على الأقل',
    'any.required': 'كلمة المرور مطلوبة',
  }),
});

const INVALID_RESET_LINK = 'رابط إعادة التعيين غير صالح أو منتهي، اطلب رابطاً جديداً';

export const resetPassword = asyncHandler(async (req, res) => {
  const { error, value } = resetPasswordSchema.validate(req.body);
  if (error) {
    const passwordProblem = error.details[0].path[0] === 'password';
    throw new ApiError(400, passwordProblem ? error.details[0].message : INVALID_RESET_LINK);
  }

  const passwordHash = await bcrypt.hash(value.password, 12);
  // One atomic step finds the token by its hash, checks expiry and consumes it, so a token
  // works once even if two requests race.
  const user = await User.findOneAndUpdate(
    { resetTokenHash: hashResetToken(value.token), resetTokenExpiry: trusted({ $gt: new Date() }) },
    { $set: { password: passwordHash }, $unset: { resetTokenHash: 1, resetTokenExpiry: 1 } },
  );
  if (!user) {
    await audit(req, 'auth.password_reset_failed', { outcome: 'failure', details: { reason: 'invalid_or_expired_link' } });
    throw new ApiError(400, INVALID_RESET_LINK);
  }
  await audit(req, 'auth.password_reset_completed', { actor: user._id, subject: user._id, subjectType: 'User' });

  sendSuccess(res, null, 'تم إعادة تعيين كلمة المرور بنجاح');
});

export const legacyResetLink = asyncHandler(async () => {
  throw new ApiError(400, INVALID_RESET_LINK);
});
