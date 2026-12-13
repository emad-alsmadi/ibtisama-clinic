import { describe, expect, it } from 'vitest';
import { api, bearer, clinicDate, seedClinic, useTestDb } from './helpers.js';
import { Dentist } from '../src/models/Dentist.js';
import { generateSlots } from '../src/utils/slots.js';

useTestDb();

const dentist = (workingDays) => ({ fullName: 'د. جديد', specialty: 'عام', bio: 'x', workingDays });
const day = (overrides = {}) => ({ day: 1, startTime: '09:00', endTime: '17:00', slotMinutes: 30, ...overrides });

describe('P0-06: working hours are validated (SEC-09)', () => {
  it('A-S9: slotMinutes 0 is rejected with 400 and nothing is saved', async () => {
    const c = await seedClinic();
    const res = await api().post('/api/dentists').set(bearer(c.admin)).send(dentist([day({ slotMinutes: 0 })]));
    expect(res.status).toBe(400);
    expect(await Dentist.countDocuments({ fullName: 'د. جديد' })).toBe(0);
  });

  it.each([
    ['a slot length outside the allowed set', day({ slotMinutes: 7 })],
    ['a negative slot length', day({ slotMinutes: -30 })],
    ['a malformed start time', day({ startTime: '9am' })],
    ['an hour past 23', day({ endTime: '24:30' })],
    ['an end before the start', day({ startTime: '17:00', endTime: '09:00' })],
    ['an end equal to the start', day({ startTime: '09:00', endTime: '09:00' })],
    ['a day outside 0-6', day({ day: 7 })],
  ])('rejects %s with 400', async (_label, wd) => {
    const c = await seedClinic();
    const res = await api().post('/api/dentists').set(bearer(c.admin)).send(dentist([wd]));
    expect(res.status).toBe(400);
  });

  it('rejects the same weekday listed twice', async () => {
    const c = await seedClinic();
    const res = await api().post('/api/dentists').set(bearer(c.admin))
      .send(dentist([day(), day({ startTime: '18:00', endTime: '20:00' })]));
    expect(res.status).toBe(400);
  });

  it('rejects bad working hours on update too', async () => {
    const c = await seedClinic();
    const res = await api().put(`/api/dentists/${c.general._id}`).set(bearer(c.admin))
      .send(dentist([day({ slotMinutes: 0 })]));
    expect(res.status).toBe(400);
    expect((await Dentist.findById(c.general._id)).workingDays[0].slotMinutes).toBe(30);
  });

  it('accepts valid working hours', async () => {
    const c = await seedClinic();
    const res = await api().post('/api/dentists').set(bearer(c.admin))
      .send(dentist([day(), day({ day: 4, startTime: '08:30', endTime: '13:15', slotMinutes: 45 })]));
    expect(res.status).toBe(201);
  });

  it('the model enforces the same rules for writes that bypass the controller', async () => {
    await expect(Dentist.create(dentist([day({ slotMinutes: 0 })]))).rejects.toThrow(/slotMinutes/);
    await expect(Dentist.create(dentist([day({ startTime: '17:00', endTime: '09:00' })]))).rejects.toThrow(/endTime must be after startTime/);
    await expect(Dentist.create(dentist([day({ startTime: '25:00' })]))).rejects.toThrow(/startTime/);
    await expect(Dentist.create(dentist([day(), day()]))).rejects.toThrow(/only once/);

    const ok = await Dentist.create(dentist([day()]));
    await expect(
      Dentist.findByIdAndUpdate(ok._id, { workingDays: [day({ slotMinutes: 0 })] })
    ).rejects.toThrow(/slotMinutes/);
    await expect(
      Dentist.findByIdAndUpdate(ok._id, { workingDays: [day({ startTime: '17:00', endTime: '09:00' })] })
    ).rejects.toThrow(/endTime must be after startTime/);
    await expect(Dentist.findByIdAndUpdate(ok._id, { workingDays: [day(), day()] })).rejects.toThrow(/only once/);
  });
});

describe('P0-06: generateSlots cannot hang', () => {
  it('throws within 10 ms for a step of 0 instead of looping forever', () => {
    const started = performance.now();
    expect(() => generateSlots(day({ slotMinutes: 0 }), 30, [], [])).toThrow(/slotMinutes/);
    expect(performance.now() - started).toBeLessThan(10);
  });

  it.each([NaN, -15, 2.5, undefined])('throws for slotMinutes %s', (step) => {
    expect(() => generateSlots(day({ slotMinutes: step }), 30, [], [])).toThrow();
  });

  it('throws for a non-positive service duration', () => {
    expect(() => generateSlots(day(), 0, [], [])).toThrow(/duration/);
  });

  it('still produces the expected slots', () => {
    const slots = generateSlots(day({ startTime: '09:00', endTime: '11:00' }), 60, [{ startTime: '10:00', endTime: '10:30' }], []);
    expect(slots).toEqual([
      { startTime: '09:00', endTime: '10:00', available: true },
      { startTime: '09:30', endTime: '10:30', available: false },
      { startTime: '10:00', endTime: '11:00', available: false },
    ]);
  });

  it('a dentist with legacy invalid hours gets an error response, not a frozen API', async () => {
    const c = await seedClinic();
    await Dentist.collection.updateOne({ _id: c.general._id }, { $set: { 'workingDays.$[].slotMinutes': 0 } });
    const res = await api().get('/api/slots/available')
      .query({ dentistId: c.general._id.toString(), serviceId: c.checkup._id.toString(), date: clinicDate(1) });
    expect(res.status).toBe(500);
    expect((await api().get('/api/health')).status).toBe(200);
  });
});
