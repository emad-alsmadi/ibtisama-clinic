import mongoose from 'mongoose';
import asyncHandler from 'express-async-handler';
import Joi from 'joi';
import { Appointment } from '../models/Appointment.js';
import { User } from '../models/User.js';
import { ApiError, sendSuccess } from '../utils/apiResponse.js';
import { canCancelAppointment, getDayOfWeek } from '../utils/slots.js';
import { sendAppointmentConfirmation } from '../utils/email.js';
import { isStaff } from '../config/permissions.js';
import { audit } from '../infra/audit.js';
import { config } from '../config/env.js';
import { assertTransition } from '../domain/appointmentStatus.js';
import { addDays, clinicToday } from '../utils/clinicTime.js';
import {
  bookAppointment,
  computeAvailableSlots,
  patientBookingSchema,
  slotQuerySchema,
  staffBookingSchema,
} from '../services/booking.js';

// Query operators written here are trusted; sanitizeFilter turns any other `$` key into a literal.
const { trusted } = mongoose;

export const getAvailableSlots = asyncHandler(async (req, res) => {
  const { error, value } = slotQuerySchema.validate(req.query, { allowUnknown: true });
  if (error) throw new ApiError(400, error.details[0].message);

  const slots = await computeAvailableSlots(value);
  sendSuccess(res, { slots });
});

const populateForResponse = (query) =>
  query
    .populate('patient', 'fullName email phone')
    .populate('dentist', 'fullName specialty')
    .populate('service', 'name durationMinutes priceEstimate');

/** The booking is already committed: a mail failure is logged, never returned to the client (BUG-04). */
function notifyBooked(req, appointment) {
  sendAppointmentConfirmation({
    patientName: appointment.patient.fullName,
    email: appointment.patient.email,
    serviceName: appointment.service.name,
    dentistName: appointment.dentist.fullName,
    date: appointment.date,
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    status: appointment.status,
  }).catch((err) => {
    req.log.error({ err: { message: err.message, code: err.code }, appointmentId: appointment._id }, 'booking email failed');
  });
}

export const createAppointment = asyncHandler(async (req, res) => {
  const { error, value } = patientBookingSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const created = await bookAppointment({ ...value, patientId: req.user.userId, byStaff: false });
  await audit(req, 'appointment.created', { subject: created._id, subjectType: 'Appointment', details: { byStaff: false, status: created.status } });
  const appointment = await populateForResponse(Appointment.findById(created._id));
  notifyBooked(req, appointment);
  sendSuccess(res, appointment, 'تم حجز الموعد بنجاح', 201);
});

export const createAdminAppointment = asyncHandler(async (req, res) => {
  const { error, value } = staffBookingSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const created = await bookAppointment({ ...value, byStaff: true });
  await audit(req, 'appointment.created', {
    subject: created._id,
    subjectType: 'Appointment',
    details: { byStaff: true, patient: value.patientId, status: created.status },
  });
  const appointment = await populateForResponse(Appointment.findById(created._id));
  notifyBooked(req, appointment);
  sendSuccess(res, appointment, 'تم حجز الموعد للمريض', 201);
});

export const getMyAppointments = asyncHandler(async (req, res) => {
  const { upcoming } = req.query;
  const today = clinicToday();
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

/**
 * Moves an appointment to a new status if the state machine allows it (BUG-05). The update only
 * applies if the status is still the one we checked, so two staff clicks cannot both win.
 */
async function changeStatus(req, appointment, to, fields = {}) {
  assertTransition(appointment.status, to);
  const updated = await Appointment.findOneAndUpdate(
    { _id: appointment._id, status: appointment.status },
    { $set: { status: to, ...fields } },
    { new: true }
  );
  if (!updated) throw new ApiError(409, 'تغيّرت حالة الموعد للتو، أعد تحميل الصفحة', 'status_changed');
  await audit(req, `appointment.${to}`, {
    subject: appointment._id,
    subjectType: 'Appointment',
    details: { from: appointment.status, to },
  });
  return updated;
}

export const cancelAppointment = asyncHandler(async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 500) : undefined;
  const appointment = await Appointment.findById(req.params.id);

  if (!appointment) throw new ApiError(404, 'الموعد غير موجود');

  const isOwner = appointment.patient.toString() === req.user.userId;
  const staff = isStaff(req.user.roles);

  if (!isOwner && !staff) throw new ApiError(403, 'ليس لديك صلاحية لإلغاء هذا الموعد');

  assertTransition(appointment.status, 'cancelled');
  if (isOwner && !staff) {
    const hoursBefore = config().cancelHoursBefore;
    if (!canCancelAppointment(appointment.date, appointment.startTime, hoursBefore)) {
      throw new ApiError(400, `لا يمكن الإلغاء قبل أقل من ${hoursBefore} ساعة من الموعد`);
    }
  }

  const cancelled = await changeStatus(req, appointment, 'cancelled', {
    cancellationReason: reason,
    cancelledAt: new Date(),
  });

  const populated = await Appointment.findById(cancelled._id)
    .populate('dentist', 'fullName')
    .populate('service', 'name');

  sendSuccess(res, populated, 'تم إلغاء الموعد');
});

export const confirmAppointment = asyncHandler(async (req, res) => {
  const appointment = await Appointment.findById(req.params.id);
  if (!appointment) throw new ApiError(404, 'الموعد غير موجود');

  const confirmed = await changeStatus(req, appointment, 'confirmed', { confirmedAt: new Date() });
  sendSuccess(res, confirmed, 'تم تأكيد الموعد');
});

export const completeAppointment = asyncHandler(async (req, res) => {
  const appointment = await Appointment.findById(req.params.id);
  if (!appointment) throw new ApiError(404, 'الموعد غير موجود');

  const completed = await changeStatus(req, appointment, 'completed');
  sendSuccess(res, completed, 'تم إكمال الموعد');
});

export const getDashboardStats = asyncHandler(async (_req, res) => {
  const today = clinicToday();
  // "This week" is the clinic's calendar week, Sunday to Saturday, by appointment date. It used to
  // be "from 7 days ago onwards", which also counted every future booking (BUG-10).
  const weekStart = addDays(today, -getDayOfWeek(today));
  const weekEnd = addDays(weekStart, 6);

  const [todayAppointments, weekCount, topServices] = await Promise.all([
    Appointment.find({ date: today, status: trusted({ $nin: ['cancelled'] }) })
      .populate('patient', 'fullName phone')
      .populate('dentist', 'fullName')
      .populate('service', 'name')
      .sort({ startTime: 1 }),
    Appointment.countDocuments({ date: trusted({ $gte: weekStart, $lte: weekEnd }), status: trusted({ $ne: 'cancelled' }) }),
    Appointment.aggregate([
      { $match: { date: { $gte: weekStart, $lte: weekEnd }, status: { $ne: 'cancelled' } } },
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

  sendSuccess(res, { todayAppointments, weekCount, weekStart, weekEnd, topServices });
});

const staffNotesSchema = Joi.object({
  staffNotes: Joi.string().allow('').max(2000).required(),
})
  // The web client used to send `adminNotes`; accept it during the transition.
  .rename('adminNotes', 'staffNotes');

/** Staff notes about a patient: a separate field the patient can neither read nor overwrite (BUG-07, SEC-07). */
export const updatePatientNotes = asyncHandler(async (req, res) => {
  if (!/^[0-9a-f]{24}$/i.test(req.params.id)) throw new ApiError(400, 'معرف المريض غير صالح');
  const { error, value } = staffNotesSchema.validate(req.body);
  if (error) throw new ApiError(400, error.details[0].message);

  const user = await User.findOneAndUpdate(
    { _id: req.params.id, roles: 'patient' },
    { $set: { staffNotes: value.staffNotes, staffNotesUpdatedAt: new Date(), staffNotesUpdatedBy: req.user.userId } },
    { new: true, projection: '+staffNotes +staffNotesUpdatedAt' }
  );
  if (!user) throw new ApiError(404, 'المريض غير موجود');
  await audit(req, 'patient.notes_updated', { subject: user._id, subjectType: 'User', details: { length: value.staffNotes.length } });
  sendSuccess(res, {
    id: user._id,
    fullName: user.fullName,
    staffNotes: user.staffNotes,
    staffNotesUpdatedAt: user.staffNotesUpdatedAt,
  });
});

export const getPatients = asyncHandler(async (req, res) => {
  const patients = await User.find({ roles: 'patient' })
    .select('fullName email phone medicalNotes +staffNotes +staffNotesUpdatedAt createdAt')
    .sort({ createdAt: -1 });
  // The list includes every patient's notes, so reading it is an access to clinical notes.
  await audit(req, 'patient.notes_viewed', { details: { scope: 'patient_list', count: patients.length } });
  sendSuccess(
    res,
    patients.map((p) => ({
      id: p._id,
      fullName: p.fullName,
      email: p.email,
      phone: p.phone,
      medicalNotes: p.medicalNotes,
      staffNotes: p.staffNotes,
      staffNotesUpdatedAt: p.staffNotesUpdatedAt,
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
