// Behaviour that is already correct on main and must stay that way (AUDIT_REPORT Appendix A controls).
import { describe, expect, it } from 'vitest';
import { api, bearer, clinicDate, PASSWORD, seedClinic, useTestDb } from './helpers.js';

useTestDb();

describe('baseline', () => {
  it('health reports the database as connected', async () => {
    const res = await api().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, db: 'connected' });
  });

  it('logs in with the right password and rejects a wrong one', async () => {
    await seedClinic();
    const ok = await api().post('/api/auth/login').send({ email: 'patient@example.com', password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.roles).toEqual(['patient']);
    const bad = await api().post('/api/auth/login').send({ email: 'patient@example.com', password: 'wrong-password' });
    expect(bad.status).toBe(401);
  });

  it('A-S6: registration cannot assign roles', async () => {
    const res = await api().post('/api/auth/register').send({
      fullName: 'مهاجم', email: 'x@example.com', phone: '0500000009', password: 'Correct-Horse-9', roles: ['admin'],
    });
    expect(res.status).toBe(400);
  });

  it('books an available slot and then shows it as taken', async () => {
    const c = await seedClinic();
    const date = clinicDate(3);
    const booked = await api().post('/api/appointments').set(bearer(c.patient))
      .send({ dentistId: c.general._id, serviceId: c.checkup._id, date, startTime: '10:00' });
    expect(booked.status).toBe(201);
    const slots = await api().get('/api/slots/available')
      .query({ dentistId: c.general._id.toString(), serviceId: c.checkup._id.toString(), date });
    expect(slots.body.data.slots.find((s) => s.startTime === '10:00').available).toBe(false);
  });

  it("A-S8: a patient cannot read or cancel another patient's appointment", async () => {
    const c = await seedClinic();
    const booked = await api().post('/api/appointments').set(bearer(c.patient))
      .send({ dentistId: c.general._id, serviceId: c.checkup._id, date: clinicDate(3), startTime: '11:00' });
    const id = booked.body.data._id;
    expect((await api().get(`/api/appointments/${id}`).set(bearer(c.otherPatient))).status).toBe(403);
    expect((await api().patch(`/api/appointments/${id}/cancel`).set(bearer(c.otherPatient)).send({})).status).toBe(403);
  });
});
