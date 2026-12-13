import crypto from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { logger } from '../infra/logger.js';

// A caller-supplied id (from a proxy or the web app) is kept only if it is short and plain,
// so it cannot inject text into logs or headers.
const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

export function requestIdFor(req) {
  const incoming = req.headers['x-request-id'];
  return typeof incoming === 'string' && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID();
}

/**
 * Gives every request an id (`req.id`, echoed as `X-Request-Id`) and a child logger (`req.log`),
 * and logs one line per response. Only the method, path (no query string), status and timing are
 * logged: no headers, cookies or bodies.
 */
export const requestLogging = pinoHttp({
  logger,
  genReqId(req, res) {
    const id = requestIdFor(req);
    res.setHeader('X-Request-Id', id);
    return id;
  },
  // req.log carries only { reqId }; the completion line adds the serialized request.
  quietReqLogger: true,
  customAttributeKeys: { reqId: 'reqId' },
  serializers: {
    req: (req) => ({ method: req.method, path: req.url.split('?')[0], ip: req.remoteAddress }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
  customLogLevel(_req, res, err) {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  // Health checks would drown everything else.
  autoLogging: { ignore: (req) => req.url.startsWith('/api/health') },
});
