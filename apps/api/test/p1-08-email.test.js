import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bearer, seedClinic, useTestDb } from './helpers.js';
import { startSmtpSink } from './smtpSink.js';
import { resetConfig } from '../src/config/env.js';
import { escapeHtml, transportOptions } from '../src/utils/email.js';
import { User } from '../src/models/User.js';
import { captureLogs } from '../src/infra/logger.js';

useTestDb();

let sink;
async function useSink(host = '127.0.0.1') {
  sink = await startSmtpSink({ host });
  process.env.SMTP_HOST = host;
  process.env.SMTP_PORT = String(sink.port);
  resetConfig();
}
afterEach(async () => {
  vi.restoreAllMocks();
  await sink?.close();
  sink = undefined;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  resetConfig();
});

const book = (c) => api().post('/api/appointments').set(bearer(c.patient))
  .send({ dentistId: c.general._id, serviceId: c.checkup._id, date: '2027-01-10', startTime: '10:00' });

describe('P1-08: email hygiene', () => {
  it('SEC-17: names are HTML-escaped in the confirmation email', async () => {
    const c = await seedClinic();
    await User.updateOne({ _id: c.patient._id }, { fullName: '<img src=x onerror=alert(1)>' });
    await useSink();
    expect((await book(c)).status).toBe(201);
    await vi.waitFor(() => expect(sink.messages).toHaveLength(1), { timeout: 5000 });
    expect(sink.messages[0].text).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(sink.messages[0].text).not.toContain('<img src=x');
  });

  it('escapeHtml covers the five HTML-significant characters', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    expect(escapeHtml(undefined)).toBe('');
  });

  it('SEC-18: a remote SMTP server must offer STARTTLS, with TLS 1.2 at least', () => {
    expect(transportOptions({ host: 'smtp.example.com', port: 587 })).toMatchObject({ secure: false, requireTLS: true, tls: { minVersion: 'TLSv1.2' } });
    expect(transportOptions({ host: 'smtp.example.com', port: 465 })).toMatchObject({ secure: true, requireTLS: false, tls: { minVersion: 'TLSv1.2' } });
    expect(transportOptions({ host: 'localhost', port: 1025 })).toMatchObject({ requireTLS: false });
  });

  it('SEC-18: nothing is sent to a non-loopback server that does not offer STARTTLS', async () => {
    const c = await seedClinic();
    await useSink('127.0.0.2'); // reachable, but not one of the loopback names the mailer exempts
    const logs = captureLogs();
    try {
      expect((await book(c)).status).toBe(201);
      await vi.waitFor(() => expect(logs.text()).toMatch(/booking email failed.*STARTTLS|STARTTLS.*booking email failed/i), { timeout: 5000 });
    } finally {
      logs.restore();
    }
    expect(sink.messages).toHaveLength(0);
  });
});
