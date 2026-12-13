// Shared helpers for the maintenance scripts in apps/api/scripts. They read the database URI
// directly instead of through config/env.js: an operator creating an admin or seeding a local
// database should not need JWT or SMTP settings.
import mongoose from 'mongoose';
import '../../src/config/db.js'; // same global Mongoose settings as the API (sanitizeFilter, runValidators)

export const DEFAULT_MONGODB_URI = 'mongodb://127.0.0.1:27017/ibtisama-clinic';

export function mongoUri(env = process.env) {
  return env.MONGODB_URI || DEFAULT_MONGODB_URI;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** True when every host in a mongodb:// URI is this machine. mongodb+srv:// is never local. */
export function isLocalMongoUri(uri) {
  const match = /^mongodb:\/\/(?:[^@/]*@)?([^/?]+)/.exec(uri);
  if (!match) return false;
  return match[1].split(',').every((hostPort) => {
    const host = hostPort.startsWith('[') ? hostPort.slice(0, hostPort.indexOf(']') + 1) : hostPort.split(':')[0];
    return LOCAL_HOSTS.has(host.toLowerCase());
  });
}

/** Database name and hosts without credentials, for messages. */
export function describeUri(uri) {
  return uri.replace(/\/\/[^@/]*@/, '//***@').replace(/\?.*$/, '');
}

export async function connect(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
}

export async function disconnect() {
  await mongoose.disconnect();
}

/** Exits with a message on stderr. Code 2 means "refused before touching any data". */
export function fail(message, code = 1) {
  console.error(`✗ ${message}`);
  process.exit(code);
}

export const ADMIN_PASSWORD_MIN = 12;
export const PASSWORD_MAX_BYTES = 72; // bcrypt ignores everything after 72 bytes

export function passwordProblem(password, min = ADMIN_PASSWORD_MIN) {
  if (typeof password !== 'string' || password.length < min) {
    return `كلمة المرور يجب أن تكون ${min} حرفاً على الأقل`;
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    return `كلمة المرور أطول من ${PASSWORD_MAX_BYTES} بايت`;
  }
  return null;
}

/** Parses `--name value` and `--flag` arguments. */
export function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const [key, inline] = arg.slice(2).split(/=(.*)/s);
    if (inline !== undefined) args[key] = inline;
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) args[key] = argv[++i];
    else args[key] = true;
  }
  return args;
}
