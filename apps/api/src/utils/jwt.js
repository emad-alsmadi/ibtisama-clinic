import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

// There is no fallback secret: config() refuses to run without a strong JWT_SECRET (SEC-01).
export function signToken(payload) {
  const { secret, expiresIn, issuer, audience } = config().jwt;
  return jwt.sign(payload, secret, { algorithm: 'HS256', expiresIn, issuer, audience });
}

export function verifyToken(token) {
  const { secret, issuer, audience } = config().jwt;
  return jwt.verify(token, secret, { algorithms: ['HS256'], issuer, audience });
}

export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

export const hashResetToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

/** A 256-bit random token (43 base64url characters). Only its SHA-256 hash is stored (SEC-04). */
export function newResetToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, hash: hashResetToken(token), expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) };
}
