import { describe, expect, it } from 'vitest';
import { api, bearer, clinicDate, seedClinic, useTestDb } from './helpers.js';
import { User } from '../src/models/User.js';
import { Service } from '../src/models/Service.js';

useTestDb();

describe('P0-04: NoSQL operator injection (SEC-03, DB-04)', () => {
  it('A-S3: forgot-password rejects an operator object instead of matching the first user', async () => {
    await seedClinic();
    const res = await api().post('/api/password/forgot-password').send({ email: { $regex: '^a' } });
    expect(res.status).toBe(400);
    // On the old code the regex matched admin@example.com and overwrote its reset token.
    const withToken = await User.countDocuments({ resetTokenHash: { $exists: true } }).setOptions({ sanitizeFilter: false });
    expect(withToken).toBe(0);
  });

  it('gives a known and an unknown address the same 202 reply', async () => {
    await seedClinic();
    const known = await api().post('/api/password/forgot-password').send({ email: 'patient@example.com' });
    const unknown = await api().post('/api/password/forgot-password').send({ email: 'nobody@example.com' });
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(unknown.body).toEqual(known.body);
  });

  it('rejects a malformed address with 400', async () => {
    const res = await api().post('/api/password/forgot-password').send({ email: 'not-an-email' });
    expect(res.status).toBe(400);
  });

  it('ignores bracketed query keys, so ?category[$ne]= cannot apply an operator', async () => {
    await seedClinic();
    const all = await api().get('/api/services');
    const injected = await api().get('/api/services?category[$ne]=preventive');
    expect(injected.status).toBe(200);
    // Old code ran {category: {$ne: 'preventive'}} and returned only the other two services.
    expect(injected.body.data.total).toBe(all.body.data.total);
    expect(injected.body.data.services.map((s) => s.slug)).toContain('routine-checkup');
  });

  it('never runs a `$` key that reaches a model filter as an operator', async () => {
    await seedClinic();
    // sanitizeFilter wraps the object in $eq; a String path then refuses to cast it, so the
    // query fails instead of returning the other categories. (find(), not countDocuments():
    // Mongoose 8.24 does not sanitize countDocuments, see config/db.js.)
    await expect(Service.find({ category: { $ne: 'preventive' } })).rejects.toThrow(/Cast to string failed/);
    await expect(User.findOne({ email: { $gt: '' } })).rejects.toThrow(/Cast to string failed/);
  });

  it('still runs the operators the code means to use', async () => {
    const c = await seedClinic();
    const search = await api().get('/api/services').query({ q: 'فحص' });
    expect(search.body.data.services.map((s) => s.slug)).toEqual(['routine-checkup']);

    const date = clinicDate(2);
    const booked = await api().post('/api/appointments').set(bearer(c.patient))
      .send({ dentistId: c.general._id, serviceId: c.checkup._id, date, startTime: '10:00' });
    expect(booked.status).toBe(201);
    const upcoming = await api().get('/api/appointments/my?upcoming=true').set(bearer(c.patient));
    expect(upcoming.body.data).toHaveLength(1);
    const past = await api().get('/api/appointments/my?upcoming=false').set(bearer(c.patient));
    expect(past.body.data).toHaveLength(0);
    const range = await api().get('/api/appointments').query({ from: date, to: date }).set(bearer(c.admin));
    expect(range.body.data).toHaveLength(1);
  });

  it('DB-04: update queries enforce schema validators', async () => {
    const c = await seedClinic();
    await expect(User.findByIdAndUpdate(c.patient._id, { roles: ['superuser'] })).rejects.toThrow(/superuser/);
    expect((await User.findById(c.patient._id)).roles).toEqual(['patient']);
  });
});
