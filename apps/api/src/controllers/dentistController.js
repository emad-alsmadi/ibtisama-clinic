import mongoose from 'mongoose';
import asyncHandler from 'express-async-handler';
import Joi from 'joi';
import { Dentist } from '../models/Dentist.js';
import { Service } from '../models/Service.js';
import { ApiError, sendSuccess } from '../utils/apiResponse.js';
import { parseTime, SLOT_MINUTES, TIME_PATTERN } from '../utils/slots.js';
import { computeAvailableSlots, slotQuerySchema } from '../services/booking.js';

// Query operators written here are trusted; sanitizeFilter turns any other `$` key into a literal.
const { trusted } = mongoose;

const dentistSchema = Joi.object({
  fullName: Joi.string().required(),
  specialty: Joi.string().required(),
  bio: Joi.string().required(),
  avatarUrl: Joi.string().allow(''),
  yearsExperience: Joi.number().min(0),
  rating: Joi.number().min(0).max(5),
  isActive: Joi.boolean(),
  workingDays: Joi.array()
    .items(
      Joi.object({
        day: Joi.number().integer().min(0).max(6).required(),
        startTime: Joi.string().pattern(TIME_PATTERN).required(),
        endTime: Joi.string().pattern(TIME_PATTERN).required(),
        slotMinutes: Joi.number().valid(...SLOT_MINUTES).default(30),
      }).custom((wd, helpers) =>
        parseTime(wd.endTime) > parseTime(wd.startTime) ? wd : helpers.message('وقت نهاية الدوام يجب أن يكون بعد وقت بدايته')
      )
    )
    .unique('day'),
  services: Joi.array().items(Joi.string()),
});

export const getDentists = asyncHandler(async (req, res) => {
  const { specialty, serviceId, page = '1' } = req.query;
  const filter = { isActive: true };

  if (specialty) filter.specialty = trusted({ $regex: specialty, $options: 'i' });
  if (serviceId) filter.services = serviceId;

  const pageNum = Math.max(1, parseInt(page));
  const limit = 20;
  const skip = (pageNum - 1) * limit;

  const [dentists, total] = await Promise.all([
    Dentist.find(filter).populate('services', 'name durationMinutes').skip(skip).limit(limit),
    Dentist.countDocuments(filter),
  ]);

  sendSuccess(res, { dentists, total, page: pageNum });
});

export const getDentistById = asyncHandler(async (req, res) => {
  const dentist = await Dentist.findById(req.params.id).populate('services');
  if (!dentist || !dentist.isActive) throw new ApiError(404, 'الطبيب غير موجود');
  sendSuccess(res, dentist);
});

// Same rules as GET /api/slots/available: one implementation (services/booking.js).
export const getDentistAvailability = asyncHandler(async (req, res) => {
  const { error, value } = slotQuerySchema.validate(
    { ...req.query, dentistId: req.params.id },
    { allowUnknown: true }
  );
  if (error) throw new ApiError(400, error.details[0].message);

  const slots = await computeAvailableSlots(value);
  sendSuccess(res, { slots });
});

export const createDentist = asyncHandler(async (req, res) => {
  const { error, value } = dentistSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const dentist = await Dentist.create(value);
  sendSuccess(res, dentist, 'تم إنشاء الطبيب', 201);
});

export const updateDentist = asyncHandler(async (req, res) => {
  const { error, value } = dentistSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const dentist = await Dentist.findByIdAndUpdate(req.params.id, value, { new: true });
  if (!dentist) throw new ApiError(404, 'الطبيب غير موجود');
  sendSuccess(res, dentist, 'تم تحديث الطبيب');
});

export const deleteDentist = asyncHandler(async (req, res) => {
  const dentist = await Dentist.findByIdAndUpdate(req.params.id, { isActive: false }, { new: true });
  if (!dentist) throw new ApiError(404, 'الطبيب غير موجود');
  sendSuccess(res, null, 'تم حذف الطبيب');
});

export const getAllDentistsAdmin = asyncHandler(async (_req, res) => {
  const dentists = await Dentist.find().populate('services', 'name').sort({ fullName: 1 });
  sendSuccess(res, dentists);
});
