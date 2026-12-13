import { describe, expect, it } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { api, bearer, seedClinic, useTestDb } from './helpers.js';
import { errorHandler, notFound, toProblem } from '../src/middlewares/errorHandler.js';
import { requestLogging } from '../src/middlewares/requestId.js';

useTestDb();

function expectProblem(res, status, code) {
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect(res.body).toMatchObject({
    type: `urn:ibtisama:problem:${code}`,
    title: expect.any(String),
    status,
    code,
    detail: expect.any(String),
    message: res.body.detail,
    success: false,
    requestId: res.headers['x-request-id'],
  });
  expect(res.body.requestId).toBeTruthy();
}

describe('P1-04: one error format (BUG-12, BUG-14, API-03)', () => {
  it('A-E1: malformed JSON gives 400 invalid_json', async () => {
    const res = await api().post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expectProblem(res, 400, 'invalid_json');
  });

  it('A-E1: a 150 KB body gives 413', async () => {
    const res = await api().post('/api/auth/login').send({ email: 'a@example.com', password: 'x'.repeat(150 * 1024) });
    expectProblem(res, 413, 'payload_too_large');
  });

  it('A-E1 / BUG-14: a duplicate slug gives 409 slug_taken', async () => {
    const c = await seedClinic();
    const res = await api().post('/api/services').set(bearer(c.admin))
      .send({ name: 'مكرر', slug: 'routine-checkup', description: 'x', durationMinutes: 30, priceEstimate: 1, category: 'preventive' });
    expectProblem(res, 409, 'slug_taken');
    expect(res.body.message).not.toContain('الموعد');
  });

  it('a duplicate email gives 409 email_taken', async () => {
    await seedClinic();
    const res = await api().post('/api/auth/register').send({ fullName: 'xy', email: 'patient@example.com', phone: '0500000009', password: 'secret12' });
    expectProblem(res, 409, 'email_taken');
  });

  it('validation errors list every problem', async () => {
    const res = await api().post('/api/auth/register').send({ fullName: 'x', email: 'bad' });
    expectProblem(res, 400, 'validation_failed');
    expect(res.body.errors.map((e) => e.field).sort()).toEqual(['email', 'fullName', 'password', 'phone']);
  });

  it('auth, permission, not-found and unknown-route errors use the same shape', async () => {
    const c = await seedClinic();
    expectProblem(await api().get('/api/auth/profile'), 401, 'unauthenticated');
    expectProblem(await api().get('/api/auth/profile').set('Authorization', 'Bearer nope'), 401, 'invalid_token');
    expectProblem(await api().post('/api/auth/login').send({ email: 'patient@example.com', password: 'wrong' }), 401, 'invalid_credentials');
    expectProblem(await api().get('/api/appointments/dashboard').set(bearer(c.patient)), 403, 'forbidden');
    expectProblem(await api().get('/api/services/0123456789abcdef01234567'), 404, 'not_found');
    expectProblem(await api().get('/api/nope'), 404, 'route_not_found');
  });

  it('an unexpected error gives a generic 500 that reveals nothing about the cause', async () => {
    const app = express();
    app.use(requestLogging);
    app.get('/boom', () => { throw new Error('secret internal detail: mongodb://user:pass@db'); });
    app.use(notFound);
    app.use(errorHandler);
    const res = await supertest(app).get('/boom');
    expectProblem(res, 500, 'internal_error');
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
  });

  it('maps stray Mongoose errors to 400 instead of 500', () => {
    const cast = new mongoose.Error.CastError('ObjectId', 'nope', '_id');
    expect(toProblem(cast)).toMatchObject({ status: 400, code: 'invalid_id' });
    const validation = new mongoose.Error.ValidationError();
    validation.addError('slotMinutes', new mongoose.Error.ValidatorError({ path: 'slotMinutes', message: 'bad' }));
    expect(toProblem(validation)).toMatchObject({ status: 400, code: 'validation_failed', errors: [{ field: 'slotMinutes' }] });
    expect(toProblem({ code: 11000, keyPattern: { dentist: 1, date: 1, startTime: 1 } })).toMatchObject({ status: 409, code: 'slot_taken' });
    expect(toProblem({ code: 11000, keyPattern: { other: 1 } })).toMatchObject({ status: 409, code: 'duplicate' });
  });
});
