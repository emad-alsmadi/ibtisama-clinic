// Availability and booking rules shared by the patient and staff booking paths (BUG-15).
// Phase 0 shape: P2-02 grows this into the full BookingService.
import mongoose from 'mongoose';
import Joi from 'joi';
import { Dentist } from '../models/Dentist.js';
import { Service } from '../models/Service.js';
import { Appointment } from '../models/Appointment.js';
import { BlockedSlot } from '../models/BlockedSlot.js';
import { User } from '../models/User.js';
import { config } from '../config/env.js';
import { ApiError } from '../utils/apiResponse.js';
import { addMinutes, generateSlots, getDayOfWeek, parseTime, TIME_PATTERN } from '../utils/slots.js';
import { clinicLocalToUtc, clinicToday, isCalendarDate } from '../utils/clinicTime.js';

const { trusted } = mongoose;

/** Patients book at least this long before the start; staff may book any slot that has not started. */
export const MIN_LEAD_MINUTES = 60;

const objectId = Joi.string().hex().length(24);
const calendarDate = Joi.string().custom((value, helpers) =>
  isCalendarDate(value) ? value : helpers.message('التاريخ غير صالح')
);
const requiredMessages = { messages: { 'any.required': 'جميع حقول الحجز مطلوبة' } };

export const slotQuerySchema = Joi.object({
  dentistId: objectId.required(),
  serviceId: objectId.required(),
  date: calendarDate.required(),
}).prefs({ messages: { 'any.required': 'معرف الطبيب والتاريخ ومعرف الخدمة مطلوبة' } });

const bookingFields = {
  dentistId: objectId.required(),
  serviceId: objectId.required(),
  date: calendarDate.required(),
  startTime: Joi.string().pattern(TIME_PATTERN).required(),
  notes: Joi.string().allow('').max(1000),
};
export const patientBookingSchema = Joi.object(bookingFields).prefs(requiredMessages);
export const staffBookingSchema = Joi.object({
  ...bookingFields,
  patientId: objectId.required(),
  adminNotes: Joi.string().allow('').max(2000),
}).prefs(requiredMessages);

const NOT_AVAILABLE = 'هذا الموعد غير متاح';

function assertOffers(dentist, service) {
  if (!dentist.services.some((id) => id.equals(service._id))) {
    throw new ApiError(422, 'الطبيب لا يقدم هذه الخدمة', 'dentist_does_not_offer_service');
  }
}

/** Earliest bookable instant for a given lead time. */
function earliestStart(leadMinutes, now) {
  return now.getTime() + leadMinutes * 60_000;
}

function assertNotTooSoon(date, startTime, leadMinutes, now) {
  const startsAt = clinicLocalToUtc(date, startTime).getTime();
  if (startsAt < now.getTime()) {
    throw new ApiError(422, 'لا يمكن الحجز في وقت ماضٍ', 'slot_in_past');
  }
  if (startsAt < earliestStart(leadMinutes, now)) {
    throw new ApiError(422, `يجب الحجز قبل ${leadMinutes} دقيقة على الأقل من الموعد`, 'slot_too_soon');
  }
}

/** True when [startTime, endTime) lies inside the dentist's hours that day, on the slot grid. */
function fitsWorkingDay(dentist, date, startTime, endTime) {
  const workingDay = dentist.workingDays.find((w) => w.day === getDayOfWeek(date));
  if (!workingDay) return false;
  const start = parseTime(startTime);
  const dayStart = parseTime(workingDay.startTime);
  return (
    start >= dayStart &&
    parseTime(endTime) <= parseTime(workingDay.endTime) &&
    (start - dayStart) % workingDay.slotMinutes === 0
  );
}

/** Slots for one dentist, day and service. Slots that have started, or start within the lead time, are unavailable. */
export async function computeAvailableSlots({ dentistId, date, serviceId }, { now = new Date(), leadMinutes = MIN_LEAD_MINUTES } = {}) {
  const [dentist, service] = await Promise.all([
    Dentist.findOne({ _id: dentistId, isActive: true }),
    Service.findOne({ _id: serviceId, isActive: true }),
  ]);
  if (!dentist) throw new ApiError(404, 'الطبيب غير موجود');
  if (!service) throw new ApiError(404, 'الخدمة غير موجودة');
  assertOffers(dentist, service);

  const workingDay = dentist.workingDays.find((w) => w.day === getDayOfWeek(date));
  if (!workingDay) return [];

  const [appointments, blocked] = await Promise.all([
    Appointment.find({ dentist: dentist._id, date, status: trusted({ $ne: 'cancelled' }) }),
    BlockedSlot.find({ dentist: dentist._id, date }),
  ]);
  const ranges = (docs) => docs.map((d) => ({ startTime: d.startTime, endTime: d.endTime }));
  const slots = generateSlots(workingDay, service.durationMinutes, ranges(appointments), ranges(blocked));

  if (date > clinicToday(now)) return slots;
  const earliest = earliestStart(leadMinutes, now);
  return slots.map((slot) =>
    slot.available && clinicLocalToUtc(date, slot.startTime).getTime() < earliest ? { ...slot, available: false } : slot
  );
}

/**
 * Books one appointment. Runs in a transaction that first writes the dentist document, so two
 * bookings for the same dentist cannot both pass the overlap check (BUG-02): MongoDB aborts one with
 * a TransientTransactionError, `transaction()` retries it, and the retry sees the other booking.
 * Requires a replica set.
 */
export async function bookAppointment({ patientId, dentistId, serviceId, date, startTime, notes, adminNotes, byStaff }, { now = new Date() } = {}) {
  assertNotTooSoon(date, startTime, byStaff ? 0 : MIN_LEAD_MINUTES, now);
  // Staff bookings were always confirmed; patient bookings follow AUTO_CONFIRM.
  const status = byStaff || config().autoConfirm ? 'confirmed' : 'pending';

  return mongoose.connection.transaction(async (session) => {
    if (byStaff) {
      const patient = await User.exists({ _id: patientId, roles: 'patient' }).session(session);
      if (!patient) throw new ApiError(404, 'المريض غير موجود');
    }

    const dentist = await Dentist.findOneAndUpdate(
      { _id: dentistId, isActive: true },
      { $inc: { bookingSeq: 1 } },
      { new: true, session }
    );
    if (!dentist) throw new ApiError(404, 'الطبيب غير موجود');
    const service = await Service.findOne({ _id: serviceId, isActive: true }).session(session);
    if (!service) throw new ApiError(404, 'الخدمة غير موجودة');
    assertOffers(dentist, service);

    const endTime = addMinutes(startTime, service.durationMinutes);
    if (!fitsWorkingDay(dentist, date, startTime, endTime)) throw new ApiError(409, NOT_AVAILABLE, 'slot_unavailable');

    // HH:MM strings compare correctly as text, so this is the usual interval-overlap test.
    const overlap = { dentist: dentist._id, date, startTime: trusted({ $lt: endTime }), endTime: trusted({ $gt: startTime }) };
    // Sequential on purpose: operations in one transaction must not run in parallel on its session.
    const clash = await Appointment.exists({ ...overlap, status: trusted({ $ne: 'cancelled' }) }).session(session);
    const blocked = clash ? null : await BlockedSlot.exists(overlap).session(session);
    if (clash || blocked) throw new ApiError(409, NOT_AVAILABLE, 'slot_unavailable');

    const [appointment] = await Appointment.create(
      [
        {
          patient: patientId,
          dentist: dentist._id,
          service: service._id,
          date,
          startTime,
          endTime,
          status,
          notes,
          adminNotes,
          confirmedAt: status === 'confirmed' ? now : undefined,
        },
      ],
      { session }
    );
    return appointment;
  });
}
