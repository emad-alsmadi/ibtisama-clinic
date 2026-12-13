import { describe, expect, it } from 'vitest';
import { api, bearer, seedClinic, useTestDb } from './helpers.js';
import { createApp } from '../src/app.js';
import { Service } from '../src/models/Service.js';
import { escapeRegex } from '../src/validation/common.js';

useTestDb();

/** Every route of the app as "METHOD /path", with whether a validate() middleware guards it. */
function routeTable() {
  const rows = [];
  for (const layer of createApp()._router.stack) {
    if (!layer.handle?.stack) continue;
    const prefix = layer.regexp.source.replace('^\\', '').replace('\\/?(?=\\/|$)', '').replace(/\\\//g, '/');
    for (const routeLayer of layer.handle.stack) {
      const { route } = routeLayer;
      if (!route) continue;
      for (const method of Object.keys(route.methods)) {
        rows.push({
          route: `${method.toUpperCase()} ${prefix}${route.path === '/' ? '' : route.path}`,
          validated: route.stack.some((l) => l.handle.validates),
        });
      }
    }
  }
  return rows;
}

// Routes that take no input at all, or (legacy reset link) always answer 400.
const NO_INPUT = new Set([
  'GET /api/health',
  'POST /api/auth/logout',
  'GET /api/auth/profile',
  'POST /api/password/reset-password/:userId/:token',
  'GET /api/dentists/admin/all',
  'GET /api/appointments/dashboard',
  'GET /api/appointments/patients',
  'GET /api/appointments/users/all',
]);

describe('P1-03: every route validates its input', () => {
  it('has a validate() middleware on every route that takes input', () => {
    const rows = routeTable();
    expect(rows.length).toBeGreaterThan(30);
    const missing = rows.filter((r) => !r.validated && !NO_INPUT.has(r.route)).map((r) => r.route);
    expect(missing).toEqual([]);
    // The allowlist must not go stale.
    for (const route of NO_INPUT) expect(rows.map((r) => r.route)).toContain(route);
  });
});

describe('P1-03: malformed input gives 400, never 500 (API-04, SEC-10, BUG-13)', () => {
  const ID = '0123456789abcdef01234567';
  const cases = [
    // [who, method, path, body]
    [null, 'get', '/api/services?limit=0'],
    [null, 'get', '/api/services?limit=51'],
    [null, 'get', '/api/services?page=0'],
    [null, 'get', '/api/services?page=abc'],
    [null, 'get', '/api/services?category=nope'],
    [null, 'get', '/api/services/nope'],
    ['admin', 'get', '/api/services/admin/all?category=x'],
    ['admin', 'post', '/api/services', { name: 'x', slug: 'x', description: 'x', durationMinutes: 'abc', priceEstimate: 1, category: 'preventive' }],
    ['admin', 'post', '/api/services', { name: 'x', slug: 'Not A Slug!', description: 'x', durationMinutes: 30, priceEstimate: 1, category: 'preventive' }],
    ['admin', 'put', '/api/services/nope', {}],
    ['admin', 'delete', '/api/services/nope'],
    [null, 'get', '/api/dentists?serviceId=nope'],
    [null, 'get', '/api/dentists?page=-1'],
    [null, 'get', '/api/dentists/nope'],
    [null, 'get', '/api/dentists/nope/availability?serviceId=' + ID + '&date=2027-01-10'],
    [null, 'get', `/api/dentists/${ID}/availability?serviceId=${ID}&date=2027-02-30`],
    [null, 'get', `/api/dentists/${ID}/availability?date=2027-01-10`],
    ['admin', 'post', '/api/dentists', { fullName: 'x', specialty: 'x', bio: 'x', avatarUrl: 'javascript:alert(1)' }],
    ['admin', 'post', '/api/dentists', { fullName: 'x', specialty: 'x', bio: 'x', services: ['nope'] }],
    ['admin', 'put', '/api/dentists/nope', {}],
    ['admin', 'delete', '/api/dentists/nope'],
    [null, 'get', `/api/slots/available?dentistId=nope&serviceId=${ID}&date=2027-01-10`],
    [null, 'get', `/api/slots/available?dentistId=${ID}&serviceId=${ID}&date=10-01-2027`],
    [null, 'get', `/api/appointments/slots/available?dentistId=${ID}&serviceId=${ID}`],
    ['admin', 'get', '/api/appointments?date=2027-13-01'],
    ['admin', 'get', '/api/appointments?status=lost'],
    ['admin', 'get', '/api/appointments?dentist=nope'],
    ['admin', 'get', '/api/appointments?from=yesterday'],
    ['patient', 'get', '/api/appointments/my?upcoming=maybe'],
    ['patient', 'get', '/api/appointments/nope'],
    ['patient', 'patch', '/api/appointments/nope/cancel', {}],
    ['patient', 'patch', `/api/appointments/${ID}/cancel`, { reason: 'x'.repeat(501) }],
    ['admin', 'patch', '/api/appointments/nope/confirm'],
    ['admin', 'patch', `/api/appointments/${ID}/confirm`, { status: 'completed' }],
    ['admin', 'patch', '/api/appointments/nope/complete'],
    ['patient', 'post', '/api/appointments', { dentistId: ID, serviceId: ID, date: '2027-01-10', startTime: '25:00' }],
    ['patient', 'post', '/api/appointments', { dentistId: ID, serviceId: ID, date: '2027-01-10', startTime: '10:00', notes: { $gt: '' } }],
    ['admin', 'post', '/api/appointments/admin', { patientId: 'nope', dentistId: ID, serviceId: ID, date: '2027-01-10', startTime: '10:00' }],
    ['admin', 'patch', '/api/appointments/patients/nope/notes', { staffNotes: 'x' }],
    [null, 'post', '/api/auth/register', { fullName: 'xy', email: 'bad', phone: '0500000009', password: 'secret12' }],
    [null, 'post', '/api/auth/register', { fullName: 'xy', email: 'a@example.com', phone: '0500000009', password: 'secret12', roles: ['admin'] }],
    [null, 'post', '/api/auth/login', { email: 'a@example.com', password: { $ne: '' } }],
    ['patient', 'put', '/api/auth/profile', { dateOfBirth: 'yesterday' }],
    ['patient', 'put', '/api/auth/profile', { dateOfBirth: '2999-01-01' }],
    ['patient', 'put', '/api/auth/profile', { roles: ['admin'] }],
    [null, 'post', '/api/password/forgot-password', { email: ['a@example.com'] }],
    [null, 'post', '/api/password/reset-password', { token: 'short', password: 'secret12' }],
  ];

  it.each(cases)('%s %s %s', async (who, method, path, body) => {
    const c = await seedClinic();
    let req = api()[method](path);
    if (who) req = req.set(bearer(c[who]));
    if (body !== undefined) req = req.send(body);
    const res = await req;
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(res.body).toMatchObject({ success: false, code: 'validation_failed' });
    expect(res.body.details[0]).toMatchObject({ in: expect.any(String), path: expect.any(String), message: expect.any(String) });
    expect(res.body.message).toMatch(/[؀-ۿ]/); // Arabic, not Joi's English default
  });

  it('a malformed reset token gets the usual "invalid link" message', async () => {
    const res = await api().post('/api/password/reset-password').send({ token: 'short', password: 'secret12' });
    expect(res.body.message).toContain('رابط إعادة التعيين غير صالح');
  });
});

describe('P1-03: search text is matched literally (BUG-13)', () => {
  it('q=( returns 200 and matches a literal parenthesis instead of failing as a regex', async () => {
    await seedClinic();
    await Service.create({ name: 'تقويم (أطفال)', slug: 'kids-ortho', description: 'x', durationMinutes: 30, priceEstimate: 1, category: 'orthodontic' });
    const res = await api().get('/api/services').query({ q: '(' });
    expect(res.status).toBe(200);
    expect(res.body.data.services.map((s) => s.slug)).toEqual(['kids-ortho']);
    const dot = await api().get('/api/services').query({ q: '.' });
    expect(dot.body.data.total).toBe(0); // "." no longer matches everything
    expect((await api().get('/api/dentists').query({ specialty: '[' })).status).toBe(200);
  });

  it('escapeRegex escapes every metacharacter', () => {
    const special = '.*+?^${}()|[]\\';
    expect(new RegExp(`^${escapeRegex(special)}$`).test(special)).toBe(true);
  });

  it('valid queries are converted and defaulted', async () => {
    await seedClinic();
    const res = await api().get('/api/services').query({ page: '1', limit: '2', unknownParam: 'ignored' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ page: 1, pages: 2, total: 3 });
    expect(res.body.data.services).toHaveLength(2);
  });
});
