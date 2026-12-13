// P0-03: SEC-01 (forged tokens), BUG-08 (.env loaded too late), SEC-04 (reset tokens).
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { afterEach, describe, expect, inject, it, vi } from 'vitest';
import { readConfig, resetConfig } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { captureLogs } from '../src/infra/logger.js';
import { api, bearer, PASSWORD, seedClinic, useTestDb } from './helpers.js';
import { startSmtpSink } from './smtpSink.js';

useTestDb();

const SERVER = fileURLToPath(new URL('../src/server.js', import.meta.url));
const STRONG = 'a-strong-test-secret-a-strong-test-secret-42';

function hs256(payload, secret) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`;
  return `${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}`;
}

const freePort = () =>
  new Promise((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

/** Runs `node src/server.js` from a temporary directory holding `dotenv` as its .env file. */
function runServer(dotenv, extraEnv = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ibtisama-env-'));
  if (dotenv) fs.writeFileSync(path.join(cwd, '.env'), dotenv);
  const child = spawn(process.execPath, [SERVER], {
    cwd,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'development', ...extraEnv },
  });
  const out = { text: '' };
  child.stdout.on('data', (d) => (out.text += d));
  child.stderr.on('data', (d) => (out.text += d));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  return { child, out, exited, cleanup: () => fs.rmSync(cwd, { recursive: true, force: true }) };
}

async function waitForHealth(port, ms = 15_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

describe('configuration (SEC-01)', () => {
  it('refuses a missing, short or example JWT secret', () => {
    expect(() => readConfig({})).toThrow(/JWT_SECRET/);
    expect(() => readConfig({ JWT_SECRET: 'short' })).toThrow(/at least 32/);
    expect(() =>
      readConfig({ NODE_ENV: 'production', MONGODB_URI: 'x', CLIENT_URL: 'x', JWT_SECRET: 'your-super-secret-jwt-key-change-in-production' })
    ).toThrow(/example value/);
    expect(readConfig({ JWT_SECRET: STRONG }).jwt.secret).toBe(STRONG);
  });

  it('the server exits with a clear message when JWT_SECRET is missing', async () => {
    const run = runServer(null);
    const code = await run.exited;
    run.cleanup();
    expect(code).toBe(1);
    expect(run.out.text).toMatch(/JWT_SECRET must be set/);
  });

  it('A-S1: a token signed with the old "dev-secret" fallback is rejected', async () => {
    const c = await seedClinic();
    const forged = hs256({ userId: c.admin._id.toString(), roles: ['admin'], iat: Math.floor(Date.now() / 1000) }, 'dev-secret');
    const res = await api().get('/api/appointments/users/all').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('rejects a correctly signed token without the expected issuer and audience', async () => {
    const c = await seedClinic();
    const token = hs256({ userId: c.admin._id.toString(), roles: ['admin'], iat: Math.floor(Date.now() / 1000) }, process.env.JWT_SECRET);
    expect((await api().get('/api/auth/profile').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    expect((await api().get('/api/auth/profile').set(bearer(c.admin))).status).toBe(200);
  });
});

describe('BUG-08: settings in .env reach the email transport', () => {
  it('a reset email is delivered to the SMTP server configured in .env', async () => {
    const sink = await startSmtpSink();
    const port = await freePort();
    await seedClinic();
    const mongoUri = new URL(inject('mongoUri'));
    mongoUri.pathname = `/${mongoose.connection.name}`;
    const run = runServer(
      [
        `PORT=${port}`,
        `MONGODB_URI=${mongoUri}`,
        `JWT_SECRET=${STRONG}`,
        'CLIENT_URL=http://localhost:3000',
        'SMTP_HOST=127.0.0.1',
        `SMTP_PORT=${sink.port}`,
      ].join('\n')
    );
    try {
      await waitForHealth(port);
      const res = await fetch(`http://127.0.0.1:${port}/api/password/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'patient@example.com' }),
      });
      expect(res.status).toBeLessThan(300);
      await vi.waitFor(() => expect(sink.messages).toHaveLength(1), { timeout: 5000 });
      expect(sink.messages[0].to[0]).toContain('patient@example.com');
      const token = /reset-password\?token=([A-Za-z0-9_-]+)/.exec(sink.messages[0].text)[1];
      expect(run.out.text).not.toContain(token); // nothing in the server's own output either
    } finally {
      run.child.kill();
      await run.exited;
      run.cleanup();
      await sink.close();
    }
  });
});

describe('password reset tokens (SEC-04)', () => {
  let sink;
  afterEach(async () => {
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    resetConfig();
    await sink?.close();
    vi.restoreAllMocks();
  });

  async function requestReset(email) {
    sink = await startSmtpSink();
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(sink.port);
    resetConfig();
    const res = await api().post('/api/password/forgot-password').send({ email });
    expect(res.status).toBeLessThan(300);
    await vi.waitFor(() => expect(sink.messages.length).toBeGreaterThan(0), { timeout: 5000 });
    return /reset-password\?token=([A-Za-z0-9_-]+)/.exec(sink.messages.at(-1).text)[1];
  }

  it('issues a 256-bit token, stores only its hash, works once, and never logs it', async () => {
    const logged = [];
    for (const level of ['log', 'info', 'warn', 'error']) {
      vi.spyOn(console, level).mockImplementation((...args) => logged.push(args.map(String).join(' ')));
    }
    const logs = captureLogs(); // everything the API logger writes, at debug level
    await seedClinic();
    const token = await requestReset('patient@example.com');

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = await User.findOne({ email: 'patient@example.com' }).select('+resetTokenHash +resetTokenExpiry').lean();
    expect(stored.resetTokenHash).toBe(crypto.createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(stored)).not.toContain(token);
    const minutesLeft = (stored.resetTokenExpiry - Date.now()) / 60_000;
    expect(minutesLeft).toBeGreaterThan(29);
    expect(minutesLeft).toBeLessThanOrEqual(30);

    const ok = await api().post('/api/password/reset-password').send({ token, password: 'a-new-password-1' });
    expect(ok.status).toBe(200);
    const login = await api().post('/api/auth/login').send({ email: 'patient@example.com', password: 'a-new-password-1' });
    expect(login.status).toBe(200);

    const reuse = await api().post('/api/password/reset-password').send({ token, password: 'another-password-2' });
    expect(reuse.status).toBe(400);
    logs.restore();
    expect(logs.lines.length).toBeGreaterThan(0);
    expect(logged.join('\n')).not.toContain(token);
    expect(logs.text()).not.toContain(token);
  });

  it('rejects an expired token', async () => {
    await seedClinic();
    const token = await requestReset('patient@example.com');
    await User.updateOne({ email: 'patient@example.com' }, { resetTokenExpiry: new Date(Date.now() - 1000) });
    const res = await api().post('/api/password/reset-password').send({ token, password: 'a-new-password-1' });
    expect(res.status).toBe(400);
  });

  it('old /reset-password/:userId/:token links are refused', async () => {
    const c = await seedClinic();
    const res = await api().post(`/api/password/reset-password/${c.patient._id}/eppjs9xcdu8mxhbl617`).send({ password: 'whatever-123' });
    expect(res.status).toBe(400);
  });

  it('A-S2: the admin user list exposes no password or reset fields', async () => {
    const c = await seedClinic();
    await requestReset('admin@example.com');
    const res = await api().get('/api/appointments/users/all').set(bearer(c.admin));
    expect(res.status).toBe(200);
    const keys = new Set(res.body.data.flatMap(Object.keys));
    for (const secret of ['password', 'resetToken', 'resetTokenHash', 'resetTokenExpiry']) expect(keys.has(secret)).toBe(false);
  });

  it('the patient can still log in with the old password until the reset is used', async () => {
    await seedClinic();
    await requestReset('patient@example.com');
    const res = await api().post('/api/auth/login').send({ email: 'patient@example.com', password: PASSWORD });
    expect(res.status).toBe(200);
  });
});
