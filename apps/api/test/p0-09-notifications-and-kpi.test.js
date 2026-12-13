import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bearer, seedClinic, useTestDb } from './helpers.js';
import { startSmtpSink } from './smtpSink.js';
import { Appointment } from '../src/models/Appointment.js';
import { resetConfig } from '../src/config/env.js';
import { clinicLocalToUtc } from '../src/utils/clinicTime.js';
import { captureLogs } from '../src/infra/logger.js';

useTestDb();

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  resetConfig();
});

/** Points the mailer at a port where nothing is listening. */
async function smtpDown() {
  const sink = await startSmtpSink();
  const { port } = sink;
  await sink.close();
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(port);
  resetConfig();
}

let logs;
afterEach(() => logs?.restore());

/** Collects the API's log lines; returns an array whose join() is the error messages logged. */
function captureErrors() {
  logs = captureLogs();
  return { join: () => logs.lines.filter((l) => l.level === 'error').map((l) => JSON.stringify(l)).join('\n') };
}

describe('P0-09: a mail failure never fails a committed operation (BUG-04)', () => {
  it('A-B8: with the SMTP server down, booking returns 201 once and logs the error', async () => {
    const c = await seedClinic();
    await smtpDown();
    const errors = captureErrors();
    const date = '2027-01-10';
    const res = await api().post('/api/appointments').set(bearer(c.patient))
      .send({ dentistId: c.general._id, serviceId: c.checkup._id, date, startTime: '10:00' });
    expect(res.status).toBe(201);
    expect(await Appointment.countDocuments({ date })).toBe(1);
    await vi.waitFor(() => expect(errors.join('\n')).toMatch(/email failed/), { timeout: 5000 });
  });

  it('staff bookings behave the same', async () => {
    const c = await seedClinic();
    await smtpDown();
    const errors = captureErrors();
    const res = await api().post('/api/appointments/admin').set(bearer(c.receptionist))
      .send({ patientId: c.patient._id, dentistId: c.general._id, serviceId: c.checkup._id, date: '2027-01-10', startTime: '11:00' });
    expect(res.status).toBe(201);
    await vi.waitFor(() => expect(errors.join('\n')).toMatch(/email failed/), { timeout: 5000 });
  });

  it('forgot-password answers 202 with the usual body, so a mail failure reveals nothing', async () => {
    await seedClinic();
    await smtpDown();
    const errors = captureErrors();
    const known = await api().post('/api/password/forgot-password').send({ email: 'patient@example.com' });
    const unknown = await api().post('/api/password/forgot-password').send({ email: 'nobody@example.com' });
    expect(known.status).toBe(202);
    expect(known.body).toEqual(unknown.body);
    await vi.waitFor(() => expect(errors.join('\n')).toMatch(/email failed/), { timeout: 5000 });
    expect(errors.join('\n')).not.toMatch(/token=/);
  });
});

describe('P0-09: the weekly KPI covers this week only (BUG-10)', () => {
  it('counts non-cancelled appointments dated Sunday to Saturday of the current clinic week', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(clinicLocalToUtc('2026-12-16', '10:00', 'Asia/Riyadh')); // Wednesday
    const c = await seedClinic();
    const doc = (date, startTime, extra = {}) => ({
      patient: c.patient._id, dentist: c.general._id, service: c.checkup._id,
      date, startTime, endTime: '23:59', status: 'confirmed', ...extra,
    });
    await Appointment.create([
      doc('2026-12-12', '10:00'), // last Saturday
      doc('2026-12-13', '10:00'), // Sunday: in
      doc('2026-12-16', '10:00'), // today: in
      doc('2026-12-19', '10:00'), // Saturday: in
      doc('2026-12-19', '11:00', { status: 'cancelled' }),
      doc('2026-12-20', '10:00'), // next Sunday
      doc('2027-03-01', '10:00', { service: c.extraction._id }), // far future: used to be counted
    ]);

    const res = await api().get('/api/appointments/dashboard').set(bearer(c.admin));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ weekCount: 3, weekStart: '2026-12-13', weekEnd: '2026-12-19' });
    expect(res.body.data.topServices).toEqual([expect.objectContaining({ name: 'فحص دوري', count: 3 })]);
    expect(res.body.data.todayAppointments).toHaveLength(1);
  });
});
