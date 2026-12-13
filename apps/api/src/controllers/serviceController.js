import mongoose from 'mongoose';
import asyncHandler from 'express-async-handler';
import Joi from 'joi';
import { Service } from '../models/Service.js';
import { ApiError, sendSuccess } from '../utils/apiResponse.js';

// Query operators written here are trusted; sanitizeFilter turns any other `$` key into a literal.
const { trusted } = mongoose;

const serviceSchema = Joi.object({
  name: Joi.string().required().messages({ 'any.required': 'اسم الخدمة مطلوب' }),
  slug: Joi.string().required(),
  description: Joi.string().required(),
  durationMinutes: Joi.number().min(15).required(),
  priceEstimate: Joi.number().min(0).required(),
  icon: Joi.string().default('Stethoscope'),
  category: Joi.string()
    .valid('preventive', 'restorative', 'surgical', 'cosmetic', 'orthodontic', 'pediatric')
    .required(),
  isActive: Joi.boolean().default(true),
});

export const getServices = asyncHandler(async (req, res) => {
  const { category, q, page = '1', limit = '20' } = req.query;
  const filter = { isActive: true };

  if (category) filter.category = category;
  if (q) filter.name = trusted({ $regex: q, $options: 'i' });

  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(50, parseInt(limit));
  const skip = (pageNum - 1) * limitNum;

  const [services, total] = await Promise.all([
    Service.find(filter).sort({ name: 1 }).skip(skip).limit(limitNum),
    Service.countDocuments(filter),
  ]);

  sendSuccess(res, { services, total, page: pageNum, pages: Math.ceil(total / limitNum) });
});

export const getServiceById = asyncHandler(async (req, res) => {
  const service = await Service.findById(req.params.id);
  if (!service || !service.isActive) throw new ApiError(404, 'الخدمة غير موجودة');
  sendSuccess(res, service);
});

export const createService = asyncHandler(async (req, res) => {
  const { error, value } = serviceSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const service = await Service.create(value);
  sendSuccess(res, service, 'تم إنشاء الخدمة', 201);
});

export const updateService = asyncHandler(async (req, res) => {
  const { error, value } = serviceSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const service = await Service.findByIdAndUpdate(req.params.id, value, { new: true });
  if (!service) throw new ApiError(404, 'الخدمة غير موجودة');
  sendSuccess(res, service, 'تم تحديث الخدمة');
});

export const deleteService = asyncHandler(async (req, res) => {
  const service = await Service.findByIdAndUpdate(req.params.id, { isActive: false }, { new: true });
  if (!service) throw new ApiError(404, 'الخدمة غير موجودة');
  sendSuccess(res, null, 'تم حذف الخدمة');
});

export const getAllServicesAdmin = asyncHandler(async (req, res) => {
  const { category, q } = req.query;
  const filter = {};
  if (category) filter.category = category;
  if (q) filter.name = trusted({ $regex: q, $options: 'i' });

  const services = await Service.find(filter).sort({ name: 1 });
  sendSuccess(res, services);
});
