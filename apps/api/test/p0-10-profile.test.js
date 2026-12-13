import { describe, expect, it } from 'vitest';
import { api, bearer, seedClinic, useTestDb } from './helpers.js';

useTestDb();

describe('P0-10: profile save without a date of birth (BUG-09)', () => {
  it('succeeds when the field is left out, which is what the web form now sends', async () => {
    const c = await seedClinic();
    const res = await api().put('/api/auth/profile').set(bearer(c.patient))
      .send({ fullName: 'مريض', phone: '0500000003', medicalNotes: '' });
    expect(res.status).toBe(200);
  });

  it('an empty string is still rejected, which is why the form must not send one', async () => {
    const c = await seedClinic();
    const res = await api().put('/api/auth/profile').set(bearer(c.patient))
      .send({ fullName: 'مريض', phone: '0500000003', dateOfBirth: '' });
    expect(res.status).toBe(400);
  });
});
