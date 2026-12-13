// The input schema of every route, in one place (P1-03). Routes apply them with validate();
// handlers receive already-validated, converted values.
import Joi from 'joi';
import {
  APPOINTMENT_STATUSES,
  calendarDate,
  clockTime,
  limit,
  objectId,
  page,
  searchText,
  SERVICE_CATEGORIES,
} from './common.js';
import { parseTime, SLOT_MINUTES } from '../utils/slots.js';

// ----------------------------------------------------------------- auth
const email = Joi.string().trim().lowercase().email().max(254).messages({
  'string.email': 'البريد الإلكتروني غير صالح',
  'any.required': 'البريد الإلكتروني مطلوب',
});
const fullName = Joi.string().trim().min(2).max(100).messages({
  'string.min': 'الاسم يجب أن يكون حرفين على الأقل',
  'any.required': 'الاسم الكامل مطلوب',
});
const phone = Joi.string().trim().min(9).max(20).messages({
  'string.min': 'رقم الهاتف غير صالح',
  'any.required': 'رقم الهاتف مطلوب',
});
export const newPassword = Joi.string().min(6).max(128).messages({
  'string.min': 'كلمة المرور يجب أن تكون 6 أحرف على الأقل',
  'any.required': 'كلمة المرور مطلوبة',
});

export const auth = {
  register: {
    body: Joi.object({
      fullName: fullName.required(),
      email: email.required(),
      phone: phone.required(),
      password: newPassword.required(),
    }),
  },
  login: {
    body: Joi.object({
      email: email.required(),
      password: Joi.string().max(128).required().messages({ 'any.required': 'كلمة المرور مطلوبة' }),
    }),
  },
  updateProfile: {
    body: Joi.object({
      fullName,
      phone,
      dateOfBirth: Joi.date().iso().max('now').allow(null),
      medicalNotes: Joi.string().max(2000).allow('', null),
    }),
  },
  forgotPassword: { body: Joi.object({ email: email.required() }) },
};

export const INVALID_RESET_LINK = 'رابط إعادة التعيين غير صالح أو منتهي، اطلب رابطاً جديداً';
const invalidLink = { 'string.pattern.base': INVALID_RESET_LINK, 'string.base': INVALID_RESET_LINK, 'any.required': INVALID_RESET_LINK };

export const password = {
  reset: {
    body: Joi.object({
      token: Joi.string().pattern(/^[A-Za-z0-9_-]{43}$/).required().messages(invalidLink),
      password: newPassword.required(),
    }),
  },
};

// ------------------------------------------------------------- services
const serviceBody = Joi.object({
  name: Joi.string().trim().max(100).required().messages({ 'any.required': 'اسم الخدمة مطلوب' }),
  slug: Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80).required(),
  description: Joi.string().max(2000).required(),
  durationMinutes: Joi.number().integer().min(15).max(480).required(),
  priceEstimate: Joi.number().min(0).max(1_000_000).required(),
  icon: Joi.string().max(40).default('Stethoscope'),
  category: Joi.string().valid(...SERVICE_CATEGORIES).required(),
  isActive: Joi.boolean().default(true),
});

export const services = {
  list: {
    query: Joi.object({
      category: Joi.string().valid(...SERVICE_CATEGORIES),
      q: searchText,
      page,
      limit: limit(50, 20),
    }),
  },
  adminList: { query: Joi.object({ category: Joi.string().valid(...SERVICE_CATEGORIES), q: searchText }) },
  write: { body: serviceBody },
};

// ------------------------------------------------------------- dentists
const workingDay = Joi.object({
  day: Joi.number().integer().min(0).max(6).required(),
  startTime: clockTime.required(),
  endTime: clockTime.required(),
  slotMinutes: Joi.number().valid(...SLOT_MINUTES).default(30),
}).custom((wd, helpers) =>
  parseTime(wd.endTime) > parseTime(wd.startTime) ? wd : helpers.message('وقت نهاية الدوام يجب أن يكون بعد وقت بدايته')
);

const dentistBody = Joi.object({
  fullName: Joi.string().trim().max(100).required(),
  specialty: Joi.string().trim().max(100).required(),
  bio: Joi.string().max(2000).required(),
  avatarUrl: Joi.string().uri({ scheme: ['https'] }).max(500).allow(''),
  yearsExperience: Joi.number().integer().min(0).max(80),
  rating: Joi.number().min(0).max(5),
  isActive: Joi.boolean(),
  workingDays: Joi.array().items(workingDay).max(7).unique('day'),
  services: Joi.array().items(objectId).max(100).unique(),
});

export const dentists = {
  list: { query: Joi.object({ specialty: searchText, serviceId: objectId, page }) },
  availability: { query: Joi.object({ serviceId: objectId.required(), date: calendarDate.required() }) },
  write: { body: dentistBody },
};

// ---------------------------------------------------------- appointments
const bookingFields = {
  dentistId: objectId.required(),
  serviceId: objectId.required(),
  date: calendarDate.required(),
  startTime: clockTime.required(),
  notes: Joi.string().allow('').max(1000),
};
const requiredBookingField = { messages: { 'any.required': 'جميع حقول الحجز مطلوبة' } };

export const appointments = {
  slots: {
    query: Joi.object({
      dentistId: objectId.required(),
      serviceId: objectId.required(),
      date: calendarDate.required(),
    }).prefs({ messages: { 'any.required': 'معرف الطبيب والتاريخ ومعرف الخدمة مطلوبة' } }),
  },
  create: { body: Joi.object(bookingFields).prefs(requiredBookingField) },
  createByStaff: {
    body: Joi.object({
      ...bookingFields,
      patientId: objectId.required(),
      adminNotes: Joi.string().allow('').max(2000),
    }).prefs(requiredBookingField),
  },
  mine: { query: Joi.object({ upcoming: Joi.string().valid('true', 'false') }) },
  list: {
    query: Joi.object({
      date: calendarDate,
      dentist: objectId,
      status: Joi.string().valid(...APPOINTMENT_STATUSES),
      from: calendarDate,
      to: calendarDate,
    }),
  },
  cancel: { body: Joi.object({ reason: Joi.string().allow('').max(500) }) },
  staffNotes: {
    body: Joi.object({ staffNotes: Joi.string().allow('').max(2000).required() })
      // The web client used to send `adminNotes`; accept it during the transition.
      .rename('adminNotes', 'staffNotes'),
  },
};
