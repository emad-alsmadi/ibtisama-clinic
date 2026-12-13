// Building blocks for request validation (P1-03). Every route validates its params, query and body
// with these before the handler runs, so malformed input gives 400, never a 500 from a cast or a
// bad regular expression (API-04, SEC-10, BUG-13).
import Joi from 'joi';
import { isCalendarDate } from '../utils/clinicTime.js';
import { TIME_PATTERN } from '../utils/slots.js';

export const objectId = Joi.string().hex().length(24).messages({
  'string.hex': '{{#label}} غير صالح',
  'string.length': '{{#label}} غير صالح',
});

export const calendarDate = Joi.string().custom((value, helpers) =>
  isCalendarDate(value) ? value : helpers.message('{{#label}}: التاريخ غير صالح، الصيغة YYYY-MM-DD')
);

export const clockTime = Joi.string().pattern(TIME_PATTERN).messages({
  'string.pattern.base': '{{#label}}: الوقت غير صالح، الصيغة HH:MM',
});

/** Free-text search. Escaped before it reaches a $regex (see escapeRegex). */
export const searchText = Joi.string().trim().max(100).allow('');

export const page = Joi.number().integer().min(1).max(10_000).default(1);
export const limit = (max = 50, fallback = 20) => Joi.number().integer().min(1).max(max).default(fallback);

export const SERVICE_CATEGORIES = Object.freeze(['preventive', 'restorative', 'surgical', 'cosmetic', 'orthodontic', 'pediatric']);
export const APPOINTMENT_STATUSES = Object.freeze(['pending', 'confirmed', 'completed', 'cancelled', 'no_show']);

/** Route params shaped `/:id`. */
export const idParams = Joi.object({ id: objectId.required() });

/** No body expected (PATCH actions). An empty object or no body at all is fine. */
export const emptyBody = Joi.object({});

/** Arabic defaults for Joi's built-in messages; a schema's own `.messages()` still wins. */
export const ARABIC_MESSAGES = {
  'any.required': '{{#label}} مطلوب',
  'any.only': '{{#label}}: قيمة غير مسموحة',
  'any.unknown': 'الحقل {{#label}} غير مسموح',
  'object.unknown': 'الحقل {{#label}} غير مسموح',
  'object.base': 'يجب أن يكون {{#label}} كائن JSON',
  'string.base': '{{#label}} يجب أن يكون نصاً',
  'string.empty': '{{#label}} مطلوب',
  'string.min': '{{#label}} أقصر من المسموح ({{#limit}})',
  'string.max': '{{#label}} أطول من المسموح ({{#limit}})',
  'string.email': 'البريد الإلكتروني غير صالح',
  'string.pattern.base': '{{#label}} غير صالح',
  'string.hex': '{{#label}} غير صالح',
  'string.length': '{{#label}} غير صالح',
  'number.base': '{{#label}} يجب أن يكون رقماً',
  'number.integer': '{{#label}} يجب أن يكون عدداً صحيحاً',
  'number.min': '{{#label}} أقل من المسموح ({{#limit}})',
  'number.max': '{{#label}} أكبر من المسموح ({{#limit}})',
  'boolean.base': '{{#label}} يجب أن يكون true أو false',
  'array.base': '{{#label}} يجب أن يكون قائمة',
  'array.unique': '{{#label}} فيه قيمة مكررة',
  'date.base': '{{#label}}: التاريخ غير صالح',
  'date.format': '{{#label}}: التاريخ غير صالح',
  'date.max': '{{#label}}: التاريخ متأخر أكثر من المسموح',
  'date.min': '{{#label}}: التاريخ مبكر أكثر من المسموح',
  'string.uri': '{{#label}}: رابط غير صالح',
  'string.uriCustomScheme': '{{#label}}: يجب أن يكون رابط https',
  'array.max': '{{#label}} فيه عناصر أكثر من المسموح ({{#limit}})',
  'array.includesRequiredUnknowns': '{{#label}} ناقص',
};

/** For $regex: the user's text matched literally, never as a pattern (BUG-13, SEC-10). */
export function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
