// Validated configuration. server.js calls loadConfig() at start-up and exits with a readable
// message if anything is wrong; the rest of the code reads settings through config().

const EXAMPLE_JWT_SECRET = 'your-super-secret-jwt-key-change-in-production'; // value shipped in .env.example

export class ConfigError extends Error {
  constructor(problems) {
    super(`Invalid configuration:\n- ${problems.join('\n- ')}`);
    this.problems = problems;
  }
}

function isTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function readConfig(env = process.env) {
  const problems = [];
  const production = env.NODE_ENV === 'production';

  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32) {
    problems.push('JWT_SECRET must be set and at least 32 characters long (generate one with: openssl rand -base64 48)');
  } else if (production && jwtSecret === EXAMPLE_JWT_SECRET) {
    problems.push('JWT_SECRET is still the example value from .env.example');
  }

  if (production && !env.MONGODB_URI) problems.push('MONGODB_URI is required in production');
  if (production && !env.CLIENT_URL) problems.push('CLIENT_URL is required in production (CORS and links in emails)');

  const cancelHoursBefore = Number(env.CANCEL_HOURS_BEFORE ?? 24);
  if (!Number.isInteger(cancelHoursBefore) || cancelHoursBefore < 0) {
    problems.push('CANCEL_HOURS_BEFORE must be a whole number of hours (0 or more)');
  }

  const clinicTimeZone = env.CLINIC_TZ || 'Asia/Riyadh';
  if (!isTimeZone(clinicTimeZone)) problems.push(`CLINIC_TZ "${clinicTimeZone}" is not a valid IANA time zone`);

  const smtpPort = Number(env.SMTP_PORT || 587);
  if (env.SMTP_HOST && !(Number.isInteger(smtpPort) && smtpPort > 0)) problems.push('SMTP_PORT must be a port number');

  if (problems.length) throw new ConfigError(problems);

  return Object.freeze({
    production,
    port: Number(env.PORT || 5000),
    mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/ibtisama-clinic',
    clientUrl: (env.CLIENT_URL || 'http://localhost:3000').replace(/\/+$/, ''),
    jwt: { secret: jwtSecret, expiresIn: env.JWT_EXPIRES_IN || '7d', issuer: 'ibtisama-api', audience: 'ibtisama-web' },
    autoConfirm: env.AUTO_CONFIRM === 'true',
    cancelHoursBefore,
    clinicTimeZone,
    smtp: env.SMTP_HOST
      ? {
          host: env.SMTP_HOST,
          port: smtpPort,
          user: env.SMTP_USER || undefined,
          pass: env.SMTP_PASS || undefined,
          from: env.EMAIL_FROM || 'عيادة ابتسامة <noreply@ibtisama-clinic.com>',
        }
      : null,
  });
}

let cached;

/** The validated configuration, read once from process.env. */
export function config() {
  cached ??= readConfig();
  return cached;
}

/** Re-reads process.env on the next config() call. For tests that change the environment. */
export function resetConfig() {
  cached = undefined;
}
