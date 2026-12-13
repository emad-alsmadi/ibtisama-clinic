import mongoose from 'mongoose';
import asyncHandler from 'express-async-handler';
import { Service } from '../models/Service.js';
import { ApiError, sendSuccess } from '../utils/apiResponse.js';
import { escapeRegex } from '../validation/common.js';

// Query operators written here are trusted; sanitizeFilter turns any other `$` key into a literal.
const { trusted } = mongoose;

export const getServices = asyncHandler(async (req, res) => {
  // Validated by the route: page and limit are integers in range, q is plain text.
  const { category, q, page: pageNum, limit: limitNum } = req.query;
  const filter = { isActive: true };

  if (category) filter.category = category;
  if (q) filter.name = trusted({ $regex: escapeRegex(q), $options: 'i' });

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
  const service = await Service.create(req.body);
  sendSuccess(res, service, 'تم إنشاء الخدمة', 201);
});

export const updateService = asyncHandler(async (req, res) => {
  const service = await Service.findByIdAndUpdate(req.params.id, req.body, { new: true });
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
  if (q) filter.name = trusted({ $regex: escapeRegex(q), $options: 'i' });

  const services = await Service.find(filter).sort({ name: 1 });
  sendSuccess(res, services);
});
