import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bearer, PASSWORD, seedClinic, useTestDb } from './helpers.js';
import { startSmtpSink } from './smtpSink.js';
import { captureLogs } from '../src/infra/logger.js';
import { resetConfig } from '../src/config/env.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Dentist } from '../src/models/Dentist.js';
import { signToken } from '../src/utils/jwt.js';

useTestDb();

let logs;
let sink;
afterEach(async () => {
  logs?.restore();
  logs = undefined;
  await sink?.close();
  sink = undefined;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  resetConfig();
});

describe('P1-07: structured request logs', () => {
  it('logs one JSON line per request with a reqId that is also returned as X-Request-Id', async () => {
    logs = captureLogs();
    const res = await api().get('/api/services?q=x');
    const id = res.headers['x-request-id'];
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const line = logs.lines.find((l) => l.reqId === id);
    expect(line).toMatchObject({ level: 'info', service: 'ibtisama-api', req: { method: 'GET', path: '/api/services' }, res: { statusCode: 200 } });
    expect(line.req.path).not.toContain('?'); // no query strings in logs
    expect(typeof line.responseTime).toBe('number');
  });

  it('keeps a well-formed incoming X-Request-Id and replaces anything else', async () => {
    const kept = await api().get('/api/services').set('X-Request-Id', 'proxy-1234abcd');
    expect(kept.headers['x-request-id']).toBe('proxy-1234abcd');
    const replaced = await api().get('/api/services').set('X-Request-Id', 'bad id; with spaces and "quotes"');
    expect(replaced.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('logs unexpected errors at error level with the request id', async () => {
    const c = await seedClinic();
    await Dentist.collection.updateOne({ _id: c.general._id }, { $set: { 'workingDays.$[].slotMinutes': 0 } });
    logs = captureLogs();
    const res = await api().get('/api/slots/available')
      .query({ dentistId: c.general._id.toString(), serviceId: c.checkup._id.toString(), date: '2027-01-10' });
    expect(res.status).toBe(500);
    const err = logs.lines.find((l) => l.msg === 'unhandled error');
    expect(err).toMatchObject({ level: 'error', reqId: res.headers['x-request-id'], err: { message: expect.stringContaining('slotMinutes') } });
  });

  it('never writes passwords, tokens, cookies or Authorization headers', async () => {
    const c = await seedClinic();
    sink = await startSmtpSink();
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(sink.port);
    resetConfig();
    logs = captureLogs();

    const newPassword = 'Brand-New-Secret-77';
    await api().post('/api/auth/register').send({ fullName: 'جديد', email: 'new@example.com', phone: '0511111111', password: 'Register-Secret-55' });
    const login = await api().post('/api/auth/login').send({ email: 'patient@example.com', password: PASSWORD });
    await api().post('/api/auth/login').send({ email: 'patient@example.com', password: 'Wrong-Secret-99' });
    const jwt = signToken({ userId: c.patient._id.toString(), roles: ['patient'] });
    await api().get('/api/auth/profile').set('Authorization', `Bearer ${jwt}`).set('Cookie', `token=${jwt}`);
    await api().post('/api/password/forgot-password').send({ email: 'patient@example.com' });
    await vi.waitFor(() => expect(sink.messages).toHaveLength(1), { timeout: 5000 });
    const resetToken = /token=([A-Za-z0-9_-]{43})/.exec(sink.messages[0].text)[1];
    await api().post('/api/password/reset-password').send({ token: resetToken, password: newPassword });
    // Something that throws inside a handler, with the secrets in the request.
    await api().post('/api/appointments').set(bearer(c.patient)).send({ password: newPassword, token: resetToken });

    const text = logs.text();
    expect(logs.lines.length).toBeGreaterThan(8);
    for (const secret of [PASSWORD, 'Register-Secret-55', 'Wrong-Secret-99', newPassword, jwt, resetToken, login.body.data.token]) {
      expect(text).not.toContain(secret);
    }
    // Any field with a secret-looking name is redacted.
    expect(text).not.toMatch(/"(password|token|authorization|cookie|resetUrl)":"(?!\[REDACTED\])/i);
  });
});

describe('P1-07: audit trail', () => {
  const events = async (event) => AuditLog.find({ event }).sort({ at: 1 }).lean();

  it('five failed logins produce five auth.login_failed rows', async () => {
    const c = await seedClinic();
    for (let i = 0; i < 4; i += 1) {
      await api().post('/api/auth/login').send({ email: 'patient@example.com', password: `wrong-${i}` });
    }
    await api().post('/api/auth/login').send({ email: 'ghost@example.com', password: 'whatever' });
    const rows = await events('auth.login_failed');
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({ outcome: 'failure', email: 'patient@example.com', details: { reason: 'bad_password' } });
    expect(rows[0].subject.toString()).toBe(c.patient._id.toString());
    expect(rows[4]).toMatchObject({ email: 'ghost@example.com', details: { reason: 'unknown_email' } });
    expect(rows[0].requestId).toBeTruthy();
    expect(rows[0].ip).toBeTruthy();
    expect(JSON.stringify(rows)).not.toMatch(/wrong-|whatever/);
  });

  it('records successful logins, reset requests, note changes, note access and appointment changes', async () => {
    const c = await seedClinic();
    await api().post('/api/auth/login').send({ email: 'patient@example.com', password: PASSWORD });
    await api().post('/api/password/forgot-password').send({ email: 'nobody@example.com' });
    await api().patch(`/api/appointments/patients/${c.patient._id}/notes`).set(bearer(c.receptionist)).send({ staffNotes: 'allergy' });
    await api().get('/api/appointments/patients').set(bearer(c.receptionist));
    const booked = await api().post('/api/appointments').set(bearer(c.patient))
      .send({ dentistId: c.general._id, serviceId: c.checkup._id, date: '2027-01-10', startTime: '10:00' });
    await api().patch(`/api/appointments/${booked.body.data._id}/cancel`).set(bearer(c.admin)).send({});

    expect(await events('auth.login_succeeded')).toHaveLength(1);
    expect((await events('auth.password_reset_requested'))[0]).toMatchObject({ email: 'nobody@example.com', details: { accountExists: false } });
    const notes = (await events('patient.notes_updated'))[0];
    expect(notes.actor.toString()).toBe(c.receptionist._id.toString());
    expect(notes.subject.toString()).toBe(c.patient._id.toString());
    expect(JSON.stringify(notes)).not.toContain('allergy'); // the note itself stays out of the trail
    expect(await events('patient.notes_viewed')).toHaveLength(1);
    expect(await events('appointment.created')).toHaveLength(1);
    expect((await events('appointment.cancelled'))[0]).toMatchObject({ actorRoles: ['admin'], details: { from: 'confirmed', to: 'cancelled' } });
  });

  it('a failing audit write never fails the request', async () => {
    await seedClinic();
    vi.spyOn(AuditLog, 'create').mockRejectedValue(new Error('disk full'));
    logs = captureLogs();
    const res = await api().post('/api/auth/login').send({ email: 'patient@example.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(logs.lines.some((l) => l.msg === 'audit log write failed')).toBe(true);
    vi.restoreAllMocks();
  });
});
