import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { Service } from '../src/models/Service.js';
import { Dentist } from '../src/models/Dentist.js';
import { signToken } from '../src/utils/jwt.js';

export const PASSWORD = 'Correct-Horse-9';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4); // low cost: tests only

/** Connects Mongoose to a fresh database for this test file and empties it before every test. */
export function useTestDb() {
  beforeAll(async () => {
    await mongoose.connect(inject('mongoUri'), { dbName: `test_${crypto.randomBytes(6).toString('hex')}` });
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });
  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
}

export const api = () => supertest(createApp());

export const bearer = (user) => ({ Authorization: `Bearer ${signToken({ userId: user._id.toString(), roles: user.roles })}` });

/** 'YYYY-MM-DD' in the clinic's time zone, `days` from today. */
export function clinicDate(days = 0, timeZone = process.env.CLINIC_TZ || 'Asia/Riyadh') {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(Date.now() + days * 86_400_000));
}

const everyDay = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, startTime: '09:00', endTime: '17:00', slotMinutes: 30 }));

/** Users, services and dentists shaped like the seed, with every weekday open so any date works. */
export async function seedClinic() {
  const [admin, receptionist, patient, otherPatient] = await User.create([
    { fullName: 'مدير', email: 'admin@example.com', phone: '0500000001', password: PASSWORD_HASH, roles: ['admin'] },
    { fullName: 'استقبال', email: 'reception@example.com', phone: '0500000002', password: PASSWORD_HASH, roles: ['receptionist'] },
    { fullName: 'مريض', email: 'patient@example.com', phone: '0500000003', password: PASSWORD_HASH, roles: ['patient'] },
    { fullName: 'مريض آخر', email: 'patient2@example.com', phone: '0500000004', password: PASSWORD_HASH, roles: ['patient'] },
  ]);
  const [checkup, extraction, whitening] = await Service.create([
    { name: 'فحص دوري', slug: 'routine-checkup', description: 'x', durationMinutes: 30, priceEstimate: 150, category: 'preventive' },
    { name: 'خلع', slug: 'extraction', description: 'x', durationMinutes: 60, priceEstimate: 300, category: 'surgical' },
    { name: 'تبييض', slug: 'whitening', description: 'x', durationMinutes: 60, priceEstimate: 800, category: 'cosmetic' },
  ]);
  const [general, surgeon] = await Dentist.create([
    { fullName: 'د. عام', specialty: 'أسنان عامة', bio: 'x', workingDays: everyDay, services: [checkup._id, extraction._id] },
    { fullName: 'د. جراح', specialty: 'جراحة فم', bio: 'x', workingDays: everyDay, services: [extraction._id] },
  ]);
  return { admin, receptionist, patient, otherPatient, checkup, extraction, whitening, general, surgeon };
}

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** URI of this file's test database, as a script run from the command line would receive it. */
export function testDbUri() {
  const url = new URL(inject('mongoUri'));
  url.pathname = `/${mongoose.connection.name}`;
  return url.toString();
}

/** Runs apps/api/scripts/<script> in a child process against this file's test database. */
export function runScript(script, args = [], env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join('scripts', script), ...args], {
      cwd: apiRoot,
      env: { PATH: process.env.PATH, NODE_ENV: 'development', MONGODB_URI: testDbUri(), ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('exit', (code) => resolve({ code, output }));
  });
}
