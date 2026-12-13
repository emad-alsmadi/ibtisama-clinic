import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { describe, expect, inject, it } from 'vitest';
import { api, seedClinic, useTestDb } from './helpers.js';
import { User } from '../src/models/User.js';
import { Service } from '../src/models/Service.js';
import { Dentist } from '../src/models/Dentist.js';
import { isLocalMongoUri } from '../scripts/lib/cli.js';

useTestDb();

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** URI of this file's test database, as a script run from the command line would receive it. */
function testDbUri() {
  const url = new URL(inject('mongoUri'));
  url.pathname = `/${mongoose.connection.name}`;
  return url.toString();
}

function runScript(script, args = [], env = {}) {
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

const counts = async () => ({
  users: await User.countDocuments(),
  services: await Service.countDocuments(),
  dentists: await Dentist.countDocuments(),
});

describe('P0-05: seed:demo refuses to touch real data (SEC-15)', () => {
  it('exits non-zero under NODE_ENV=production and leaves the data alone', async () => {
    await seedClinic();
    const before = await counts();
    const run = await runScript('seed-demo.js', ['--reset'], { NODE_ENV: 'production', DEMO_PASSWORD: 'demo-password-123' });
    expect(run.code).not.toBe(0);
    expect(run.output).toContain('NODE_ENV=production');
    expect(await counts()).toEqual(before);
    expect(await User.exists({ email: 'admin@ibtisama.com' })).toBeNull();
  });

  it('refuses a database on another host before connecting', async () => {
    const started = Date.now();
    const run = await runScript('seed-demo.js', ['--reset'], { MONGODB_URI: 'mongodb://user:secret@db.example.com:27017/clinic' });
    expect(run.code).toBe(2);
    expect(run.output).toContain('db.example.com');
    expect(run.output).not.toContain('secret'); // credentials are masked in the message
    expect(Date.now() - started).toBeLessThan(5000); // no 10 s server-selection wait
  });

  it('refuses a database that already has users unless --reset is given', async () => {
    await seedClinic();
    const before = await counts();
    const run = await runScript('seed-demo.js', [], { DEMO_PASSWORD: 'demo-password-123' });
    expect(run.code).toBe(2);
    expect(await counts()).toEqual(before);
  });

  it('seeds a local database with --reset, using DEMO_PASSWORD', async () => {
    await seedClinic();
    const run = await runScript('seed-demo.js', ['--reset'], { DEMO_PASSWORD: 'demo-password-123' });
    expect(run.code, run.output).toBe(0);
    expect(run.output).not.toContain('demo-password-123');
    expect(await counts()).toEqual({ users: 3, services: 8, dentists: 4 });
    const login = await api().post('/api/auth/login').send({ email: 'admin@ibtisama.com', password: 'demo-password-123' });
    expect(login.status).toBe(200);
    // The demo password is no longer the public "password123".
    expect((await api().post('/api/auth/login').send({ email: 'admin@ibtisama.com', password: 'password123' })).status).toBe(401);
  });

  it('rejects a short DEMO_PASSWORD', async () => {
    const run = await runScript('seed-demo.js', ['--reset'], { DEMO_PASSWORD: 'password123' });
    expect(run.code).toBe(2);
    expect(await User.countDocuments()).toBe(0);
  });

  it('recognises local and remote URIs', () => {
    expect(isLocalMongoUri('mongodb://127.0.0.1:27017/x')).toBe(true);
    expect(isLocalMongoUri('mongodb://localhost/x')).toBe(true);
    expect(isLocalMongoUri('mongodb://u:p@localhost:1,127.0.0.1:2/x?replicaSet=rs')).toBe(true);
    expect(isLocalMongoUri('mongodb://[::1]:27017/x')).toBe(true);
    expect(isLocalMongoUri('mongodb://localhost:1,db.example.com:2/x')).toBe(false);
    expect(isLocalMongoUri('mongodb+srv://cluster.example.net/x')).toBe(false);
    expect(isLocalMongoUri('mongodb://localhost.evil.example/x')).toBe(false);
  });
});

describe('P0-05: create-admin', () => {
  const adminArgs = ['--email', 'owner@example.com', '--name', 'مالك العيادة', '--phone', '0511111111'];

  it('rejects a password shorter than 12 characters and creates nothing', async () => {
    const run = await runScript('create-admin.js', adminArgs, { ADMIN_PASSWORD: 'short-pass1' });
    expect(run.code).not.toBe(0);
    expect(run.output).toContain('12');
    expect(await User.countDocuments()).toBe(0);
  });

  it('creates an admin who can log in', async () => {
    const run = await runScript('create-admin.js', adminArgs, { ADMIN_PASSWORD: 'a-long-admin-password' });
    expect(run.code, run.output).toBe(0);
    const login = await api().post('/api/auth/login').send({ email: 'owner@example.com', password: 'a-long-admin-password' });
    expect(login.status).toBe(200);
    expect(login.body.data.user.roles).toEqual(['admin']);
  });

  it('refuses an email that already has an account', async () => {
    await seedClinic();
    const run = await runScript('create-admin.js', ['--email', 'patient@example.com', '--name', 'x y', '--phone', '0511111111'], { ADMIN_PASSWORD: 'a-long-admin-password' });
    expect(run.code).not.toBe(0);
    expect((await User.findOne({ email: 'patient@example.com' })).roles).toEqual(['patient']);
  });

  it('requires an email, a name and a phone', async () => {
    const run = await runScript('create-admin.js', ['--email', 'owner@example.com'], { ADMIN_PASSWORD: 'a-long-admin-password' });
    expect(run.code).not.toBe(0);
    expect(await User.countDocuments()).toBe(0);
  });
});
