import mongoose from 'mongoose';
import asyncHandler from 'express-async-handler';
import { Dentist } from '../models/Dentist.js';
import { ApiError, sendSuccess } from '../utils/apiResponse.js';
import { computeAvailableSlots } from '../services/booking.js';
import { escapeRegex } from '../validation/common.js';

// Query operators written here are trusted; sanitizeFilter turns any other `$` key into a literal.
const { trusted } = mongoose;

export const getDentists = asyncHandler(async (req, res) => {
  const { specialty, serviceId, page: pageNum } = req.query;
  const filter = { isActive: true };

  if (specialty) filter.specialty = trusted({ $regex: escapeRegex(specialty), $options: 'i' });
  if (serviceId) filter.services = serviceId;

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
  const slots = await computeAvailableSlots({ ...req.query, dentistId: req.params.id });
  sendSuccess(res, { slots });
});

export const createDentist = asyncHandler(async (req, res) => {
  const dentist = await Dentist.create(req.body);
  sendSuccess(res, dentist, 'تم إنشاء الطبيب', 201);
});

export const updateDentist = asyncHandler(async (req, res) => {
  const dentist = await Dentist.findByIdAndUpdate(req.params.id, req.body, { new: true });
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
