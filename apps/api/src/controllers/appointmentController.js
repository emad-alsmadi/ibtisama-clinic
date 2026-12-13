import mongoose from 'mongoose';
import asyncHandler from 'express-async-handler';
import { Dentist } from '../models/Dentist.js';
import { Service } from '../models/Service.js';
import { Appointment } from '../models/Appointment.js';
import { BlockedSlot } from '../models/BlockedSlot.js';
import { User } from '../models/User.js';
import { ApiError, sendSuccess } from '../utils/apiResponse.js';
import { addMinutes, canCancelAppointment, generateSlots, getDayOfWeek } from '../utils/slots.js';
import { sendAppointmentConfirmation } from '../utils/email.js';
import { isStaff } from '../config/permissions.js';

// Query operators written here are trusted; sanitizeFilter turns any other `$` key into a literal.
const { trusted } = mongoose;

async function computeAvailableSlots(dentistId, date, serviceId) {
  const dentist = await Dentist.findById(dentistId);
  if (!dentist) throw new ApiError(404, 'الطبيب غير موجود');

  const service = await Service.findById(serviceId);
  if (!service) throw new ApiError(404, 'الخدمة غير موجودة');

  const dayOfWeek = getDayOfWeek(date);
  const workingDay = dentist.workingDays.find((w) => w.day === dayOfWeek);
  if (!workingDay) return [];

  const [appointments, blocked] = await Promise.all([
    Appointment.find({ dentist: dentistId, date, status: trusted({ $nin: ['cancelled'] }) }),
    BlockedSlot.find({ dentist: dentistId, date }),
  ]);

  const bookedRanges = appointments.map((a) => ({ startTime: a.startTime, endTime: a.endTime }));
  const blockedRanges = blocked.map((b) => ({ startTime: b.startTime, endTime: b.endTime }));

  return generateSlots(workingDay, service.durationMinutes, bookedRanges, blockedRanges);
}

export const getAvailableSlots = asyncHandler(async (req, res) => {
  const { dentistId, date, serviceId } = req.query;
  if (!dentistId || !date || !serviceId) {
    throw new ApiError(400, 'معرف الطبيب والتاريخ ومعرف الخدمة مطلوبة');
  }

  const slots = await computeAvailableSlots(dentistId, date, serviceId);
  sendSuccess(res, { slots });
});

export const createAppointment = asyncHandler(async (req, res) => {
  const { dentistId, serviceId, date, startTime, notes } = req.body;

  if (!dentistId || !serviceId || !date || !startTime) {
    throw new ApiError(400, 'جميع حقول الحجز مطلوبة');
  }

  const today = new Date().toISOString().split('T')[0];
  if (date < today) throw new ApiError(400, 'لا يمكن الحجز في تاريخ ماضٍ');

  const service = await Service.findById(serviceId);
  if (!service || !service.isActive) throw new ApiError(404, 'الخدمة غير موجودة');

  const dentist = await Dentist.findById(dentistId);
  if (!dentist || !dentist.isActive) throw new ApiError(404, 'الطبيب غير موجود');

  const slots = await computeAvailableSlots(dentistId, date, serviceId);
  const slot = slots.find((s) => s.startTime === startTime && s.available);
  if (!slot) throw new ApiError(409, 'هذا الموعد غير متاح');

  const endTime = addMinutes(startTime, service.durationMinutes);
  const autoConfirm = process.env.AUTO_CONFIRM === 'true';
  const status = autoConfirm ? 'confirmed' : 'pending';

  const appointment = await Appointment.create({
    patient: req.user.userId,
    dentist: dentistId,
    service: serviceId,
    date,
    startTime,
    endTime,
    status,
    notes,
    confirmedAt: autoConfirm ? new Date() : undefined,
  });

  const populated = await Appointment.findById(appointment._id)
    .populate('patient', 'fullName email phone')
    .populate('dentist', 'fullName specialty')
    .populate('service', 'name durationMinutes priceEstimate');

  const patient = populated.patient;
  await sendAppointmentConfirmation({
    patientName: patient.fullName,
    email: patient.email,
    serviceName: populated.service.name,
    dentistName: populated.dentist.fullName,
    date,
    startTime,
    endTime,
    status,
  });

  sendSuccess(res, populated, 'تم حجز الموعد بنجاح', 201);
});

export const createAdminAppointment = asyncHandler(async (req, res) => {
  const { patientId, dentistId, serviceId, date, startTime, notes, adminNotes } = req.body;

  if (!patientId || !dentistId || !serviceId || !date || !startTime) {
    throw new ApiError(400, 'جميع حقول الحجز مطلوبة');
  }

  const patient = await User.findById(patientId);
  if (!patient) throw new ApiError(404, 'المريض غير موجود');

  const service = await Service.findById(serviceId);
  if (!service) throw new ApiError(404, 'الخدمة غير موجودة');

  const slots = await computeAvailableSlots(dentistId, date, serviceId);
  const slot = slots.find((s) => s.startTime === startTime && s.available);
  if (!slot) throw new ApiError(409, 'هذا الموعد غير متاح');

  const endTime = addMinutes(startTime, service.durationMinutes);

  const appointment = await Appointment.create({
    patient: patientId,
    dentist: dentistId,
    service: serviceId,
    date,
    startTime,
    endTime,
    status: 'confirmed',
    notes,
    adminNotes,
    confirmedAt: new Date(),
  });

  const populated = await Appointment.findById(appointment._id)
    .populate('patient', 'fullName email phone')
    .populate('dentist', 'fullName specialty')
    .populate('service', 'name');

  await sendAppointmentConfirmation({
    patientName: patient.fullName,
    email: patient.email,
    serviceName: service.name,
    dentistName: populated.dentist.fullName,
    date,
    startTime,
    endTime,
    status: 'confirmed',
  });

  sendSuccess(res, populated, 'تم حجز الموعد للمريض', 201);
});

export const getMyAppointments = asyncHandler(async (req, res) => {
  const { upcoming } = req.query;
  const today = new Date().toISOString().split('T')[0];
  const filter = { patient: req.user.userId };

  if (upcoming === 'true') {
    filter.date = trusted({ $gte: today });
    filter.status = trusted({ $nin: ['cancelled', 'completed'] });
  } else if (upcoming === 'false') {
    filter.$or = [{ date: trusted({ $lt: today }) }, { status: trusted({ $in: ['completed', 'cancelled'] }) }];
  }

  const appointments = await Appointment.find(filter)
    .populate('dentist', 'fullName specialty avatarUrl')
    .populate('service', 'name durationMinutes priceEstimate icon')
    .sort({ date: -1, startTime: -1 });

  sendSuccess(res, appointments);
});

export const getAppointmentById = asyncHandler(async (req, res) => {
  const appointment = await Appointment.findById(req.params.id)
    .populate('patient', 'fullName email phone medicalNotes')
    .populate('dentist', 'fullName specialty avatarUrl')
    .populate('service', 'name durationMinutes priceEstimate');

  if (!appointment) throw new ApiError(404, 'الموعد غير موجود');

  const isOwner = appointment.patient._id.toString() === req.user.userId;
  const staff = isStaff(req.user.roles);

  if (!isOwner && !staff) throw new ApiError(403, 'ليس لديك صلاحية لعرض هذا الموعد');

  sendSuccess(res, appointment);
});

export const getAllAppointments = asyncHandler(async (req, res) => {
  const { date, dentist, status, from, to } = req.query;
  const filter = {};

  if (date) filter.date = date;
  if (dentist) filter.dentist = dentist;
  if (status) filter.status = status;
  if (from || to) {
    filter.date = trusted({});
    if (from) filter.date.$gte = from;
    if (to) filter.date.$lte = to;
  }

  const appointments = await Appointment.find(filter)
    .populate('patient', 'fullName email phone')
    .populate('dentist', 'fullName specialty')
    .populate('service', 'name durationMinutes')
    .sort({ date: 1, startTime: 1 });

  sendSuccess(res, appointments);
});

export const cancelAppointment = asyncHandler(async (req, res) => {
  const { reason } = req.body;
  const appointment = await Appointment.findById(req.params.id);

  if (!appointment) throw new ApiError(404, 'الموعد غير موجود');
  if (appointment.status === 'cancelled') throw new ApiError(400, 'الموعد ملغى بالفعل');

  const isOwner = appointment.patient.toString() === req.user.userId;
  const staff = isStaff(req.user.roles);

  if (!isOwner && !staff) throw new ApiError(403, 'ليس لديك صلاحية لإلغاء هذا الموعد');

  if (isOwner && !staff) {
    const hoursBefore = parseInt(process.env.CANCEL_HOURS_BEFORE || '24');
    if (!canCancelAppointment(appointment.date, appointment.startTime, hoursBefore)) {
      throw new ApiError(400, `لا يمكن الإلغاء قبل أقل من ${hoursBefore} ساعة من الموعد`);
    }
  }

  appointment.status = 'cancelled';
  appointment.cancellationReason = reason;
  appointment.cancelledAt = new Date();
  await appointment.save();

  const populated = await Appointment.findById(appointment._id)
    .populate('dentist', 'fullName')
    .populate('service', 'name');

  sendSuccess(res, populated, 'تم إلغاء الموعد');
});

export const confirmAppointment = asyncHandler(async (req, res) => {
  const appointment = await Appointment.findById(req.params.id);
  if (!appointment) throw new ApiError(404, 'الموعد غير موجود');

  appointment.status = 'confirmed';
  appointment.confirmedAt = new Date();
  await appointment.save();

  sendSuccess(res, appointment, 'تم تأكيد الموعد');
});

export const completeAppointment = asyncHandler(async (req, res) => {
  const appointment = await Appointment.findById(req.params.id);
  if (!appointment) throw new ApiError(404, 'الموعد غير موجود');

  appointment.status = 'completed';
  await appointment.save();

  sendSuccess(res, appointment, 'تم إكمال الموعد');
});

export const getDashboardStats = asyncHandler(async (_req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const [todayAppointments, weekCount, topServices] = await Promise.all([
    Appointment.find({ date: today, status: trusted({ $nin: ['cancelled'] }) })
      .populate('patient', 'fullName phone')
      .populate('dentist', 'fullName')
      .populate('service', 'name')
      .sort({ startTime: 1 }),
    Appointment.countDocuments({ date: trusted({ $gte: weekAgo }), status: trusted({ $nin: ['cancelled'] }) }),
    Appointment.aggregate([
      { $match: { date: { $gte: weekAgo }, status: { $nin: ['cancelled'] } } },
      { $group: { _id: '$service', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 5 },
      {
        $lookup: {
          from: 'services',
          localField: '_id',
          foreignField: '_id',
          as: 'service',
        },
      },
      { $unwind: '$service' },
      { $project: { name: '$service.name', count: 1 } },
    ]),
  ]);

  sendSuccess(res, { todayAppointments, weekCount, topServices });
});

export const updatePatientNotes = asyncHandler(async (req, res) => {
  const { adminNotes } = req.body;
  const user = await User.findByIdAndUpdate(req.params.id, { medicalNotes: adminNotes }, { new: true });
  if (!user) throw new ApiError(404, 'المريض غير موجود');
  sendSuccess(res, { id: user._id, fullName: user.fullName, medicalNotes: user.medicalNotes });
});

export const getPatients = asyncHandler(async (_req, res) => {
  const patients = await User.find({ roles: 'patient' })
    .select('fullName email phone medicalNotes createdAt')
    .sort({ createdAt: -1 });
  sendSuccess(
    res,
    patients.map((p) => ({
      id: p._id,
      fullName: p.fullName,
      email: p.email,
      phone: p.phone,
      medicalNotes: p.medicalNotes,
      createdAt: p.createdAt,
    }))
  );
});

export const getUsers = asyncHandler(async (_req, res) => {
  const users = await User.find().select('fullName email phone roles createdAt').sort({ createdAt: -1 });
  // Explicit fields only: the raw document leaked password-reset secrets (SEC-04).
  sendSuccess(
    res,
    users.map((u) => ({ _id: u._id, fullName: u.fullName, email: u.email, phone: u.phone, roles: u.roles, createdAt: u.createdAt }))
  );
});
