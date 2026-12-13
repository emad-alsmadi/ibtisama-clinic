// One JSON logger for the API (SEC-19). Request logs carry `reqId`; secrets are never written:
// the request serializer keeps no headers or bodies, and `redact` removes known secret keys from
// anything else that gets logged.
import pino from 'pino';

export const REDACT_PATHS = [
  'password',
  '*.password',
  'token',
  '*.token',
  'resetUrl',
  '*.resetUrl',
  'authorization',
  '*.authorization',
  'cookie',
  '*.cookie',
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

// Where log lines go. Tests swap it with captureLogs(); otherwise standard output.
let destination = (line) => process.stdout.write(line);

export const logger = pino(
  {
    level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    base: { service: 'ibtisama-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
  },
  { write: (line) => destination(line) }
);

/** Test helper: collects every log line (as parsed JSON) until `restore()` is called. */
export function captureLogs(level = 'debug') {
  const lines = [];
  const previous = { destination, level: logger.level };
  destination = (line) => lines.push(JSON.parse(line));
  logger.level = level;
  return {
    lines,
    text: () => lines.map((l) => JSON.stringify(l)).join('\n'),
    restore() {
      destination = previous.destination;
      logger.level = previous.level;
    },
  };
}
