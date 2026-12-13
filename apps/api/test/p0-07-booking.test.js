import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bearer, runScript, seedClinic, useTestDb } from './helpers.js';
import { Appointment } from '../src/models/Appointment.js';
import { BlockedSlot } from '../src/models/BlockedSlot.js';
import { Dentist } from '../src/models/Dentist.js';
import { User } from '../src/models/User.js';
import { resetConfig } from '../src/config/env.js';
import { canCancelAppointment } from '../src/utils/slots.js';
import { addDays, clinicLocalToUtc, clinicToday, isCalendarDate } from '../src/utils/clinicTime.js';

useTestDb();

/** Freezes Date only (the MongoDB driver's own timers keep running). Times are given in clinic time. */
function clinicClockAt(date, time) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clinicLocalToUtc(date, time, 'Asia/Riyadh'));
}
afterEach(() => {
  vi.useRealTimers();
});

const TODAY = '2026-12-13'; // a Sunday; the fixture dentists work every day 09:00-17:00 in 30-minute slots
const book = (c, user, body) => api().post('/api/appointments').set(bearer(user))
  .send({ dentistId: c.general._id, serviceId: c.checkup._id, ...body });
const staffBook = (c, user, body) => api().post('/api/appointments/admin').set(bearer(user))
  .send({ patientId: c.patient._id, dentistId: c.general._id, serviceId: c.checkup._id, ...body });
const slotsFor = (c, date, dentist = c.general, service = c.checkup) => api().get('/api/slots/available')
  .query({ dentistId: dentist._id.toString(), serviceId: service._id.toString(), date });
const slotAt = (res, time) => res.body.data.slots.find((s) => s.startTime === time);

describe('BUG-01: a cancelled slot can be booked again', () => {
  it('A-B1: book, cancel, then book the same slot again gives 201', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    const date = addDays(TODAY, 2);
    const first = await book(c, c.patient, { date, startTime: '09:00' });
    expect(first.status).toBe(201);
    expect((await api().patch(`/api/appointments/${first.body.data._id}/cancel`).set(bearer(c.patient)).send({})).status).toBe(200);

    expect(slotAt(await slotsFor(c, date), '09:00').available).toBe(true);
    const again = await book(c, c.otherPatient, { date, startTime: '09:00' });
    expect(again.status).toBe(201);
  });

  it('the unique index still rejects two active appointments with the same start', async () => {
    const c = await seedClinic();
    const doc = { patient: c.patient._id, dentist: c.general._id, service: c.checkup._id, date: '2027-01-10', startTime: '09:00', endTime: '09:30' };
    await Appointment.create({ ...doc, status: 'cancelled' });
    await Appointment.create({ ...doc, status: 'cancelled' });
    await Appointment.create({ ...doc, status: 'confirmed' });
    await expect(Appointment.create({ ...doc, status: 'pending' })).rejects.toMatchObject({ code: 11000 });
  });
});

describe('BUG-02: concurrent overlapping bookings', () => {
  it('A-B2: an extraction at 10:00 and a check-up at 10:30, sent together, give one 201 and one 409', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    const date = addDays(TODAY, 1);
    const [a, b] = await Promise.all([
      book(c, c.patient, { serviceId: c.extraction._id, date, startTime: '10:00' }),
      book(c, c.otherPatient, { date, startTime: '10:30' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });

  it('20 parallel overlapping requests yield exactly one 201 and nineteen 409', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    const date = addDays(TODAY, 1);
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        book(c, i % 2 ? c.patient : c.otherPatient, { serviceId: c.extraction._id, date, startTime: i % 2 ? '10:00' : '10:30' })
      )
    );
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(19);
    expect(await Appointment.countDocuments({ date, status: 'confirmed' })).toBe(1);
  });

  it('bookings for different dentists do not block each other', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    const date = addDays(TODAY, 1);
    const [a, b] = await Promise.all([
      book(c, c.patient, { serviceId: c.extraction._id, date, startTime: '10:00' }),
      book(c, c.otherPatient, { dentistId: c.surgeon._id, serviceId: c.extraction._id, date, startTime: '10:00' }),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
  });

  it('a booking overlapping a blocked period gives 409', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    const date = addDays(TODAY, 1);
    await BlockedSlot.create({ dentist: c.general._id, date, startTime: '12:00', endTime: '13:00' });
    expect((await book(c, c.patient, { serviceId: c.extraction._id, date, startTime: '11:30' })).status).toBe(409);
    expect((await book(c, c.patient, { date, startTime: '13:00' })).status).toBe(201);
  });

  it('rejects a start outside working hours or off the slot grid with 409', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    const date = addDays(TODAY, 1);
    expect((await book(c, c.patient, { date, startTime: '08:30' })).status).toBe(409);
    expect((await book(c, c.patient, { serviceId: c.extraction._id, date, startTime: '16:30' })).status).toBe(409);
    expect((await book(c, c.patient, { date, startTime: '10:10' })).status).toBe(409);
  });
});

describe('BUG-03: no bookings in the past, in clinic time', () => {
  it('a slot earlier today gives 422', async () => {
    clinicClockAt(TODAY, '11:45');
    const c = await seedClinic();
    const res = await book(c, c.patient, { date: TODAY, startTime: '09:00' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('slot_in_past');
  });

  it('a patient needs an hour of notice; staff can book any slot that has not started', async () => {
    clinicClockAt(TODAY, '11:45');
    const c = await seedClinic();
    const soon = await book(c, c.patient, { date: TODAY, startTime: '12:30' });
    expect(soon.status).toBe(422);
    expect(soon.body.code).toBe('slot_too_soon');
    expect((await book(c, c.patient, { date: TODAY, startTime: '13:00' })).status).toBe(201);
    expect((await staffBook(c, c.receptionist, { date: TODAY, startTime: '12:00' })).status).toBe(201);
    expect((await staffBook(c, c.receptionist, { date: TODAY, startTime: '11:30' })).status).toBe(422);
  });

  it('availability marks past slots and slots within the hour as taken', async () => {
    clinicClockAt(TODAY, '11:45');
    const c = await seedClinic();
    const today = await slotsFor(c, TODAY);
    expect(slotAt(today, '11:30').available).toBe(false);
    expect(slotAt(today, '12:30').available).toBe(false);
    expect(slotAt(today, '13:00').available).toBe(true);
    const yesterday = await slotsFor(c, addDays(TODAY, -1));
    expect(yesterday.body.data.slots.every((s) => !s.available)).toBe(true);
  });

  it('between 00:00 and 03:00 in Riyadh, yesterday is not bookable even though UTC still says so', async () => {
    clinicClockAt('2026-12-14', '00:30'); // 2026-12-13T21:30Z
    expect(new Date().toISOString().slice(0, 10)).toBe('2026-12-13');
    expect(clinicToday()).toBe('2026-12-14');
    const c = await seedClinic();
    expect((await book(c, c.patient, { date: '2026-12-13', startTime: '16:30' })).status).toBe(422);
  });

  it('rejects malformed dates and times with 400', async () => {
    const c = await seedClinic();
    expect((await book(c, c.patient, { date: '2027-02-30', startTime: '09:00' })).status).toBe(400);
    expect((await book(c, c.patient, { date: '2027-01-10', startTime: '9:00' })).status).toBe(400);
    expect((await book(c, c.patient, { dentistId: 'nope', date: '2027-01-10', startTime: '09:00' })).status).toBe(400);
    expect((await slotsFor(c, '2027-13-01')).status).toBe(400);
  });

  it('a patient cannot book on behalf of someone else', async () => {
    const c = await seedClinic();
    const res = await book(c, c.patient, { patientId: c.otherPatient._id, date: '2027-01-10', startTime: '09:00' });
    expect(res.status).toBe(400);
  });
});

describe('BUG-05: appointment status transitions', () => {
  const setStatus = (c, id, action) => api().patch(`/api/appointments/${id}/${action}`).set(bearer(c.admin)).send({});

  it('A-B5: confirming a cancelled appointment gives 409 invalid_transition', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    const date = addDays(TODAY, 3);
    const first = await book(c, c.patient, { serviceId: c.extraction._id, date, startTime: '14:00' });
    await setStatus(c, first.body.data._id, 'cancel');
    expect((await book(c, c.otherPatient, { date, startTime: '14:30' })).status).toBe(201);

    const res = await setStatus(c, first.body.data._id, 'confirm');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('invalid_transition');
    expect(await Appointment.countDocuments({ date, status: { $ne: 'cancelled' } }).setOptions({ sanitizeFilter: false })).toBe(1);
  });

  it('allows only the documented transitions', async () => {
    clinicClockAt(TODAY, '08:00');
    process.env.AUTO_CONFIRM = 'false';
    resetConfig();
    try {
      const c = await seedClinic();
      const date = addDays(TODAY, 3);
      const make = async (startTime) => (await book(c, c.patient, { date, startTime })).body.data;

      const a = await make('09:00');
      expect(a.status).toBe('pending');
      expect((await setStatus(c, a._id, 'complete')).status).toBe(409); // pending -> completed
      expect((await setStatus(c, a._id, 'confirm')).status).toBe(200);
      expect((await setStatus(c, a._id, 'confirm')).status).toBe(409); // already confirmed
      expect((await setStatus(c, a._id, 'complete')).status).toBe(200);
      expect((await setStatus(c, a._id, 'cancel')).status).toBe(409); // completed -> cancelled

      const b = await make('10:00');
      expect((await setStatus(c, b._id, 'cancel')).status).toBe(200);
      expect((await setStatus(c, b._id, 'complete')).status).toBe(409);
      expect((await setStatus(c, b._id, 'cancel')).status).toBe(409);
    } finally {
      process.env.AUTO_CONFIRM = 'true';
      resetConfig();
    }
  });
});

describe('BUG-06: the dentist must offer the service', () => {
  it('A-B3: whitening with the oral surgeon gives 422, for booking and availability', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    const date = addDays(TODAY, 1);
    const res = await book(c, c.patient, { dentistId: c.surgeon._id, serviceId: c.whitening._id, date, startTime: '10:00' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('dentist_does_not_offer_service');
    expect((await slotsFor(c, date, c.surgeon, c.whitening)).status).toBe(422);
    const legacyRoute = await api().get(`/api/dentists/${c.surgeon._id}/availability`)
      .query({ serviceId: c.whitening._id.toString(), date });
    expect(legacyRoute.status).toBe(422);
  });

  it('an inactive dentist has no availability and cannot be booked', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    await Dentist.updateOne({ _id: c.general._id }, { isActive: false });
    const date = addDays(TODAY, 1);
    expect((await slotsFor(c, date)).status).toBe(404);
    expect((await book(c, c.patient, { date, startTime: '10:00' })).status).toBe(404);
  });
});

describe('BUG-11: the cancellation window does not depend on the server time zone', () => {
  it('A-B9: 21.5 hours before the appointment, a patient cannot cancel', async () => {
    clinicClockAt('2026-12-10', '08:00');
    const c = await seedClinic();
    const booked = await book(c, c.patient, { date: '2026-12-11', startTime: '10:00' });
    expect(booked.status).toBe(201);
    clinicClockAt('2026-12-10', '12:30');
    const res = await api().patch(`/api/appointments/${booked.body.data._id}/cancel`).set(bearer(c.patient)).send({});
    expect(res.status).toBe(400);
    // Staff are not bound by the window.
    expect((await api().patch(`/api/appointments/${booked.body.data._id}/cancel`).set(bearer(c.receptionist)).send({})).status).toBe(200);
  });

  it.each(['UTC', 'Asia/Riyadh', 'America/New_York'])('gives the same answer with the process in %s', (tz) => {
    const saved = process.env.TZ;
    process.env.TZ = tz;
    try {
      const now = clinicLocalToUtc('2026-12-10', '12:30', 'Asia/Riyadh');
      expect(canCancelAppointment('2026-12-11', '10:00', 24, now)).toBe(false); // 21.5 h
      expect(canCancelAppointment('2026-12-11', '13:00', 24, now)).toBe(true); // 24.5 h
    } finally {
      process.env.TZ = saved;
    }
  });
});

describe('BUG-15: staff bookings follow the same rules', () => {
  it('rejects a non-patient, an inactive dentist, a service the dentist does not offer, and an overlap', async () => {
    clinicClockAt(TODAY, '08:00');
    const c = await seedClinic();
    const date = addDays(TODAY, 1);
    expect((await staffBook(c, c.receptionist, { patientId: c.admin._id, date, startTime: '10:00' })).status).toBe(404);
    expect((await staffBook(c, c.receptionist, { dentistId: c.surgeon._id, serviceId: c.whitening._id, date, startTime: '10:00' })).status).toBe(422);
    expect((await staffBook(c, c.receptionist, { date: addDays(TODAY, -1), startTime: '10:00' })).status).toBe(422);

    const ok = await staffBook(c, c.receptionist, { date, startTime: '10:00', adminNotes: 'walk-in' });
    expect(ok.status).toBe(201);
    expect(ok.body.data.status).toBe('confirmed');
    expect((await staffBook(c, c.receptionist, { patientId: c.otherPatient._id, serviceId: c.extraction._id, date, startTime: '09:30' })).status).toBe(409);

    await Dentist.updateOne({ _id: c.surgeon._id }, { isActive: false });
    expect((await staffBook(c, c.receptionist, { dentistId: c.surgeon._id, serviceId: c.extraction._id, date, startTime: '10:00' })).status).toBe(404);
  });
});

describe('clinic time helpers', () => {
  it('converts clinic wall-clock time to UTC, including DST edges', () => {
    expect(clinicLocalToUtc('2026-12-13', '09:00', 'Asia/Riyadh').toISOString()).toBe('2026-12-13T06:00:00.000Z');
    expect(clinicLocalToUtc('2026-03-29', '03:30', 'Europe/Berlin').toISOString()).toBe('2026-03-29T01:30:00.000Z');
    expect(clinicLocalToUtc('2026-07-01', '12:00', 'Europe/Berlin').toISOString()).toBe('2026-07-01T10:00:00.000Z');
  });

  it('validates calendar dates', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2027-02-29')).toBe(false);
    expect(isCalendarDate('2027-1-01')).toBe(false);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('scripts/migrate-indexes-2026-12.js', () => {
  async function legacyState() {
    const c = await seedClinic();
    const appointments = Appointment.collection;
    await appointments.dropIndex('uniq_active_slot');
    await appointments.createIndex({ dentist: 1, date: 1, startTime: 1 }, { unique: true });
    await User.collection.updateOne({ _id: c.patient._id }, { $set: { resetToken: 'plain-old-token', resetTokenExpiry: new Date() } });
    return c;
  }
  const indexNames = async () => (await Appointment.collection.indexes()).map((i) => i.name);

  it('is a dry run by default, then replaces the index and removes legacy tokens with --apply, and is idempotent', async () => {
    const c = await legacyState();

    const dry = await runScript('migrate-indexes-2026-12.js');
    expect(dry.code, dry.output).toBe(0);
    expect(await indexNames()).toContain('dentist_1_date_1_startTime_1');
    expect(await indexNames()).not.toContain('uniq_active_slot');

    const applied = await runScript('migrate-indexes-2026-12.js', ['--apply']);
    expect(applied.code, applied.output).toBe(0);
    const names = await indexNames();
    expect(names).toContain('uniq_active_slot');
    expect(names).not.toContain('dentist_1_date_1_startTime_1');
    const patient = await User.collection.findOne({ _id: c.patient._id });
    expect(patient.resetToken).toBeUndefined();
    expect(patient.resetTokenExpiry).toBeUndefined();

    const again = await runScript('migrate-indexes-2026-12.js', ['--apply']);
    expect(again.code, again.output).toBe(0);
    expect(again.output).not.toContain('إنشاء');
  });

  it('refuses when two active appointments share a start, and warns about overlaps', async () => {
    const c = await seedClinic();
    await Appointment.collection.dropIndex('uniq_active_slot');
    const doc = { patient: c.patient._id, dentist: c.general._id, service: c.checkup._id, date: '2027-01-10', status: 'confirmed' };
    await Appointment.collection.insertMany([
      { ...doc, startTime: '09:00', endTime: '09:30' },
      { ...doc, startTime: '09:00', endTime: '09:30' },
    ]);
    const run = await runScript('migrate-indexes-2026-12.js', ['--apply']);
    expect(run.code).not.toBe(0);
    expect(await indexNames()).not.toContain('uniq_active_slot');
  });

  it('warns about overlapping bookings and invalid working hours without changing them', async () => {
    const c = await seedClinic();
    const doc = { patient: c.patient._id, dentist: c.general._id, service: c.checkup._id, date: '2027-01-10', status: 'confirmed' };
    await Appointment.collection.insertMany([
      { ...doc, startTime: '10:00', endTime: '11:00' },
      { ...doc, startTime: '10:30', endTime: '11:00' },
    ]);
    await Dentist.collection.updateOne({ _id: c.surgeon._id }, { $set: { 'workingDays.0.slotMinutes': 0 } });
    const run = await runScript('migrate-indexes-2026-12.js', ['--apply']);
    expect(run.code, run.output).toBe(0);
    expect(run.output).toContain('المتداخلة');
    expect(run.output).toContain('ساعات عمل غير صالحة');
    expect(await Appointment.countDocuments()).toBe(2);
  });
});
