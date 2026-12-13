import { describe, expect, it } from 'vitest';
import { api, bearer, clinicDate, PASSWORD, runScript, seedClinic, useTestDb } from './helpers.js';
import { User } from '../src/models/User.js';

useTestDb();

const writeNotes = (actor, target, body) =>
  api().patch(`/api/appointments/patients/${target._id ?? target}/notes`).set(bearer(actor)).send(body);

describe('P0-08: staff notes are separate from the patient\'s own notes (BUG-07, SEC-07)', () => {
  it('A-B7: a patient profile save leaves the staff note unchanged', async () => {
    const c = await seedClinic();
    expect((await writeNotes(c.receptionist, c.patient, { staffNotes: 'STAFF: penicillin allergy' })).status).toBe(200);
    const save = await api().put('/api/auth/profile').set(bearer(c.patient)).send({ medicalNotes: 'none' });
    expect(save.status).toBe(200);

    const stored = await User.findById(c.patient._id).select('+staffNotes');
    expect(stored.staffNotes).toBe('STAFF: penicillin allergy');
    expect(stored.medicalNotes).toBe('none');

    const list = await api().get('/api/appointments/patients').set(bearer(c.receptionist));
    const row = list.body.data.find((p) => p.email === 'patient@example.com');
    expect(row).toMatchObject({ medicalNotes: 'none', staffNotes: 'STAFF: penicillin allergy' });
  });

  it('still accepts the old `adminNotes` key from the web client', async () => {
    const c = await seedClinic();
    expect((await writeNotes(c.admin, c.patient, { adminNotes: 'legacy key' })).status).toBe(200);
    expect((await User.findById(c.patient._id).select('+staffNotes')).staffNotes).toBe('legacy key');
  });

  it('a patient never sees staff notes', async () => {
    const c = await seedClinic();
    await writeNotes(c.receptionist, c.patient, { staffNotes: 'secret clinical alert' });

    const profile = await api().get('/api/auth/profile').set(bearer(c.patient));
    const login = await api().post('/api/auth/login').send({ email: 'patient@example.com', password: PASSWORD });
    const saved = await api().put('/api/auth/profile').set(bearer(c.patient)).send({ fullName: 'مريض معدّل' });
    const booked = await api().post('/api/appointments').set(bearer(c.patient))
      .send({ dentistId: c.general._id, serviceId: c.checkup._id, date: clinicDate(2), startTime: '10:00' });
    const detail = await api().get(`/api/appointments/${booked.body.data._id}`).set(bearer(c.patient));

    for (const res of [profile, login, saved, booked, detail]) {
      expect(res.status).toBeLessThan(300);
      expect(JSON.stringify(res.body)).not.toContain('secret clinical alert');
      expect(JSON.stringify(res.body)).not.toContain('staffNotes');
    }
  });

  it('a patient cannot write staff notes, through either route', async () => {
    const c = await seedClinic();
    expect((await writeNotes(c.patient, c.patient, { staffNotes: 'x' })).status).toBe(403);
    expect((await api().put('/api/auth/profile').set(bearer(c.patient)).send({ staffNotes: 'x' })).status).toBe(400);
    expect((await User.findById(c.patient._id).select('+staffNotes')).staffNotes).toBeUndefined();
  });

  it('A-S7: a receptionist writing notes on an admin or another staff member gets 404', async () => {
    const c = await seedClinic();
    expect((await writeNotes(c.receptionist, c.admin, { staffNotes: 'x' })).status).toBe(404);
    expect((await writeNotes(c.receptionist, c.receptionist, { staffNotes: 'x' })).status).toBe(404);
    const admin = await User.findById(c.admin._id).select('+staffNotes medicalNotes');
    expect(admin.staffNotes).toBeUndefined();
    expect(admin.medicalNotes).toBeUndefined();
  });

  it('validates the id and the body', async () => {
    const c = await seedClinic();
    expect((await writeNotes(c.admin, 'not-an-id', { staffNotes: 'x' })).status).toBe(400);
    expect((await writeNotes(c.admin, c.patient, {})).status).toBe(400);
    expect((await writeNotes(c.admin, c.patient, { staffNotes: 'x'.repeat(2001) })).status).toBe(400);
  });

  it('records who changed the note and when', async () => {
    const c = await seedClinic();
    await writeNotes(c.receptionist, c.patient, { staffNotes: 'checked' });
    const stored = await User.findById(c.patient._id).select('+staffNotesUpdatedBy +staffNotesUpdatedAt');
    expect(stored.staffNotesUpdatedBy.toString()).toBe(c.receptionist._id.toString());
    expect(stored.staffNotesUpdatedAt).toBeInstanceOf(Date);
  });
});

describe('P0-08: migration of existing notes', () => {
  it('copies a patient\'s current notes into staffNotes for review, once, and leaves staff accounts alone', async () => {
    const c = await seedClinic();
    await User.collection.updateOne({ _id: c.patient._id }, { $set: { medicalNotes: 'STAFF: penicillin allergy' } });
    await User.collection.updateOne({ _id: c.admin._id }, { $set: { medicalNotes: 'written onto admin by A-S7' } });
    await User.collection.updateOne({ _id: c.otherPatient._id }, { $set: { medicalNotes: 'old', staffNotes: 'already split' } });

    for (let i = 0; i < 2; i += 1) {
      const run = await runScript('migrate-indexes-2026-12.js', ['--apply']);
      expect(run.code, run.output).toBe(0);
    }

    const patient = await User.collection.findOne({ _id: c.patient._id });
    expect(patient.medicalNotes).toBe('STAFF: penicillin allergy');
    expect(patient.staffNotes).toMatch(/^\[للمراجعة: .*\]\nSTAFF: penicillin allergy$/);
    expect((await User.collection.findOne({ _id: c.admin._id })).staffNotes).toBeUndefined();
    expect((await User.collection.findOne({ _id: c.otherPatient._id })).staffNotes).toBe('already split');
  });
});
