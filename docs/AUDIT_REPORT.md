# Audit Report: Ibtisama Dental Clinic

| | |
|---|---|
| **Scope** | Whole repository at commit `47ebd26` (`main`): API (`apps/api`), web (`apps/web`), configuration, build, repository hygiene |
| **Date** | 2026-12-10 |
| **Method** | Read every source file. Ran the API against a throwaway MongoDB 8.0 and the web app as a production build. Reproduced each security and correctness finding with HTTP requests. Ran `tsc`, ESLint, `next build`, MongoDB `explain`, and MySQL 8.0 `EXPLAIN ANALYZE` on the proposed schema |
| **Companion documents** | [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) · [MYSQL_MIGRATION.md](MYSQL_MIGRATION.md) · [FEATURE_GAP_ANALYSIS.md](FEATURE_GAP_ANALYSIS.md) |

## Table of contents

1. [Scope correction: what the repository actually contains](#1-scope-correction-what-the-repository-actually-contains)
2. [Executive summary](#2-executive-summary)
3. [Scorecard](#3-scorecard)
4. [Architecture map](#4-architecture-map)
5. [API inventory](#5-api-inventory)
6. [Data model inventory](#6-data-model-inventory)
7. [Configuration & secrets inventory](#7-configuration--secrets-inventory)
8. [Tool results](#8-tool-results)
9. [Findings](#9-findings)
   - [9.1 Security](#91-security)
   - [9.2 Bugs & correctness](#92-bugs--correctness)
   - [9.3 Rate limiting & abuse](#93-rate-limiting--abuse-protection)
   - [9.4 HTTP security headers](#94-http-security-headers)
   - [9.5 Performance](#95-performance)
   - [9.6 Database: indexes, queries, integrity](#96-database-indexes-queries-integrity)
   - [9.7 Code quality, Clean Code & SOLID](#97-code-quality-clean-code--solid)
   - [9.8 API design](#98-api-design)
   - [9.9 Testing, DevOps & repository hygiene](#99-testing-devops--repository-hygiene)
10. [What is already done well](#10-what-is-already-done-well)
11. [Appendix A: reproduction log](#appendix-a-reproduction-log)
12. [Appendix B: verification environment](#appendix-b-verification-environment)

---

## 1. Scope correction: what the repository actually contains

The audit brief described a **Flask / SQLAlchemy / SQLite** back end (`back-end/`, `Flask_0.py`, `flask_session/`, `instance/clinic.db`), a Sanity client, recharts, Radix UI and a CI workflow `.github/workflows/npm-grunt.yml`. **None of these exist in this repository, in any commit.** I checked `git log --all --name-only` across all 5 commits; nothing was ever added and later removed.

What the repository actually is:

| Brief assumed | Repository actually has |
|---|---|
| Flask app factory, Blueprints | **Express 4.22** REST API, ES modules, `apps/api/src/server.js` |
| SQLAlchemy + SQLite (`instance/clinic.db`) | **Mongoose 8.24 + MongoDB** (`apps/api/src/config/db.js`) |
| Filesystem server-side sessions | **Stateless JWT** (7 days) in an httpOnly cookie **and** in `localStorage` |
| Next.js 15, Sanity, recharts, Radix | **Next.js 16.2.1** (App Router, Turbopack, React Compiler), React 19.2.4, TanStack Query, zod, framer-motion. No Sanity, recharts or Radix |
| `.github/workflows/npm-grunt.yml` | **No CI at all** |
| Committed venv, `__pycache__`, DB files | **Clean history**: no build output, env files or databases were ever committed (§9.9) |

Consequences for the deliverables:

- The Python tool chain in the brief (ruff, mypy, bandit, pip-audit) does not apply. I used the Node equivalents: `tsc`, ESLint, `npm audit`, `next build`.
- Fixes use Express equivalents: `helmet` instead of Flask-Talisman, `express-rate-limit` + Redis store instead of Flask-Limiter, Joi/zod instead of Marshmallow/Pydantic, Knex migrations instead of Alembic, Vitest + Supertest instead of pytest.
- **Deliverable 3 becomes a MongoDB → MySQL migration**, not SQLite → MySQL. That is a larger change because the persistence layer is rewritten, not just re-pointed. [MYSQL_MIGRATION.md](MYSQL_MIGRATION.md) covers it, including whether it is worth doing (§1 there).

## 2. Executive summary

**Overall risk: HIGH.** It becomes **CRITICAL** in any deployment where `JWT_SECRET` is not set, because the API then silently signs tokens with the public string `dev-secret`.

This is a well-structured, readable codebase with a polished Arabic RTL front end. Several basics are done right: bcrypt (cost 12), a single-origin CORS allowlist, Joi validation on auth payloads that blocks mass assignment, and ownership checks on appointments. The problems are concentrated in four places:

1. **Authentication hardening** is missing:
   - the JWT secret has a fallback;
   - reset tokens are weak;
   - tokens can't be revoked;
   - there is no rate limiting;
   - NoSQL operators are accepted in a public endpoint.
2. **The booking core is not safe under real use.** Concurrent requests create overlapping appointments. Cancelled slots can never be re-booked. The appointment state machine is unenforced. One bad working-hours value lets one anonymous request crash the server.
3. **Patient-safety data handling.** The patient and the clinic share one "medical notes" field, and the patient's next profile save silently overwrites the clinic's note (e.g. an allergy).
4. **No safety net.** No tests, CI, structured logs, backups or readiness checks, and the production build script fails on Node 22.

### Top 10 issues

| # | ID | Severity | Issue | Verified |
|---|---|---|---|---|
| 1 | [SEC-01](#sec-01) | Critical | JWT secret falls back to `'dev-secret'`: anyone can forge an admin token | ✅ forged token read all users |
| 2 | [SEC-09](#sec-09) | High | `slotMinutes: 0` makes slot generation loop forever: one anonymous request kills the API | ✅ process died (OOM) |
| 3 | [SEC-03](#sec-03) | High | NoSQL operator injection in `forgot-password` enables account enumeration and overwrites any user's reset token | ✅ |
| 4 | [SEC-04](#sec-04) | High | Reset tokens from `Math.random()`, stored in plain text, printed to logs, visible to admins | ✅ |
| 5 | [BUG-02](#bug-02) | High | Concurrent bookings create overlapping appointments for the same dentist | ✅ both `201` |
| 6 | [BUG-01](#bug-01) | High | A cancelled slot shows as free but can never be booked again (unique index counts cancelled rows) | ✅ `409` |
| 7 | [BUG-08](#bug-08) + [BUG-04](#bug-04) | High | SMTP settings in `.env` are ignored (ESM import order), so every booking returns `500` *after* the appointment is saved | ✅ |
| 8 | [BUG-07](#bug-07) | High | Patient profile save overwrites staff-written medical notes | ✅ |
| 9 | [SEC-02](#sec-02) / [SEC-06](#sec-06) | High | 7-day bearer token kept in `localStorage`; logout, password reset and role removal do not revoke it | ✅ token valid after logout |
| 10 | [SEC-05](#sec-05) | High | No rate limiting or lockout anywhere (combined with 6-character passwords) | ✅ 25/25 attempts processed |

Also important: [SEC-15](#sec-15), where the seed script wipes all users and creates `admin@ibtisama.com / password123` with no environment guard. And [OPS-01](#ops-01)/[OPS-02](#ops-02)/[OPS-03](#ops-03): zero tests, no CI, and a broken production build script.

### Finding counts

| Category | Critical | High | Medium | Low | Total |
|---|---|---|---|---|---|
| Security (SEC) | 1 | 7 | 7 | 5 | 20 |
| Bugs & correctness (BUG) | 0 | 5 | 6 | 6 | 17 |
| Performance (PERF) | 0 | 1 | 2 | 4 | 7 |
| Database (DB) | 0 | 0 | 3 | 3 | 6 |
| Code quality (CQ) | 0 | 0 | 3 | 4 | 7 |
| API design (API) | 0 | 0 | 2 | 6 | 8 |
| Testing/DevOps (OPS) | 0 | 3 | 3 | 2 | 8 |
| **Total** | **1** | **16** | **26** | **30** | **73** |

## 3. Scorecard

| Dimension | Score | Rationale |
|---|---|---|
| **Security** | **3 / 10** | Good: bcrypt-12, CORS allowlist, ownership checks, Joi on auth. Bad: forgeable tokens (SEC-01), injection (SEC-03), weak reset (SEC-04), no rate limits (SEC-05), no revocation (SEC-06), no headers (SEC-08), no audit trail (SEC-19) |
| **Performance** | **5 / 10** | Fine at today's data size. 160 KB gz of unused icons on the two most visited pages (PERF-01), no SSR for public pages (PERF-02), collection scans on hot queries (PERF-03) |
| **Code quality** | **5 / 10** | Readable, consistent naming, small files. But fat controllers with no service or repository layer (CQ-01), duplicated slot logic (CQ-02), 5 ESLint errors (CQ-06), untyped API |
| **API design** | **4 / 10** | Consistent `{success, message, data}` envelope. But three endpoints for one resource, verbs in paths, user resources under `/appointments`, no pagination, no versioning, no machine-readable errors, `500` for client errors |
| **DB design** | **4 / 10** | Reasonable documents. Dates as zone-less strings, no referential integrity, wrong unique index, missing indexes, money as float, validators skipped on update |
| **Testing** | **0 / 10** | No test runner, no tests, no fixtures |
| **DevOps** | **2 / 10** | Lockfile, `.gitignore` and `.env.example` present, history clean. No CI, Docker, logging, monitoring, backups or readiness; production build script fails |

## 4. Architecture map

```
Browser (Next.js 16 client components, React Query, axios)
   │  Authorization: Bearer <JWT from localStorage>  +  cookie "token" (httpOnly, SameSite=Lax)
   ▼
Express 4 API  ── apps/api/src/server.js
   ├─ cors(CLIENT_URL, credentials) → express.json() → cookieParser()
   ├─ routes/*Routes.js ── middlewares/auth.js (authenticate / authorize / requireRole)
   ├─ controllers/*Controller.js   ← HTTP + validation + business rules + Mongoose queries
   ├─ utils/slots.js (slot generation), utils/email.js (nodemailer, synchronous)
   └─ models/*.js (Mongoose) ──► MongoDB
```

There is no service, repository or DTO layer and no config module. `process.env` is read in 6 files. `server.js` starts listening on import, so the app cannot be loaded by a test harness without a live database.

## 5. API inventory

Base URL `/api` with no version prefix. Envelope is `{success, message?, data}`. Auth is `Authorization: Bearer` or the `token` cookie. "Perm" refers to `apps/api/src/config/permissions.js`. **Web?** says whether `apps/web` calls the endpoint.

| # | Method | Path | Auth / permission | Input | Output | Status codes (observed) | Web? | Issues |
|---|---|---|---|---|---|---|---|---|
| 1 | GET | `/health` | public | – | `{ok, db}` | 200 even if DB down | – | API-06 |
| 2 | POST | `/auth/register` | public | body `{fullName,email,phone,password}` (Joi) | `{user, token}` + cookie | 201, 400, 409, 500 | ✓ | SEC-02, SEC-12, SEC-13 |
| 3 | POST | `/auth/login` | public | body `{email,password}` (Joi) | `{user, token}` + cookie | 200, 400, 401 | ✓ | SEC-02, SEC-05, SEC-12 |
| 4 | POST | `/auth/logout` | public | – | clears cookie | 200 (also for `text/plain`) | ✓ | SEC-06, SEC-16 |
| 5 | GET | `/auth/profile` | authenticated | – | user (incl. `medicalNotes`) | 200, 401, 404 | ✓ | – |
| 6 | PUT | `/auth/profile` | authenticated | body `{fullName?,phone?,dateOfBirth?,medicalNotes?}` (Joi) | user | 200, 400 | ✓ | BUG-07, BUG-09 |
| 7 | POST | `/password/forgot-password` | public | body `{email}` **unvalidated** | message | 200, 400, 500 | ✓ | SEC-03, SEC-04, SEC-12 |
| 8 | POST | `/password/reset-password/:userId/:token` | public | body `{password}` | message | 200, 400, 500 (bad id) | ✓ | SEC-04, SEC-13 |
| 9 | GET | `/services` | public | query `category,q,page,limit` | `{services,total,page,pages}` | 200, 500 (bad regex) | ✓ | SEC-03, SEC-10, BUG-13 |
| 10 | GET | `/services/admin/all` | `services:write` | query `category,q` | Service[] (unpaginated) | 200 | ✓ | SEC-10 |
| 11 | GET | `/services/:id` | public | – | Service | 200, 404, 500 (bad id) | ✓ | BUG-12 |
| 12 | POST | `/services` | `services:write` | body (Joi) | Service | 201, 400, 409 (wrong message) | ✗ | BUG-14 |
| 13 | PUT | `/services/:id` | `services:write` | full body (Joi) | Service | 200, 400, 404, 500 | ✗ | DB-04 |
| 14 | DELETE | `/services/:id` | `services:write` | – | soft delete | 200, 404 | ✗ | – |
| 15 | GET | `/dentists` | public | query `specialty,serviceId,page` | `{dentists,total,page}` | 200 | ✓ | SEC-10, API-02 |
| 16 | GET | `/dentists/admin/all` | `dentists:write` | – | Dentist[] | 200 | ✓ | – |
| 17 | GET | `/dentists/:id/availability` | public | query `date,serviceId` | `{slots}` | 200, 400, 404, **hang** | ✗ | SEC-09, CQ-02 |
| 18 | GET | `/dentists/:id` | public | – | Dentist (+services) | 200, 404, 500 | ✓ | – |
| 19 | POST | `/dentists` | `dentists:write` | body (Joi) | Dentist | 201, 400 | ✗ | SEC-09 |
| 20 | PUT | `/dentists/:id` | `dentists:write` | full body (Joi) | Dentist | 200, 400, 404, 500 | ✗ | SEC-09 |
| 21 | DELETE | `/dentists/:id` | `dentists:write` | – | soft delete | 200, 404 | ✗ | – |
| 22 | GET | `/slots/available` | public | query `dentistId,date,serviceId` | `{slots}` | 200, 400, 404, 500 | ✓ | SEC-09 |
| 23 | GET | `/appointments/slots/available` | public | same as #22 | `{slots}` | same | ✗ | API-01 (duplicate) |
| 24 | GET | `/appointments/dashboard` | `appointments:manage` | – | `{todayAppointments,weekCount,topServices}` | 200 | ✓ | BUG-10 |
| 25 | GET | `/appointments/patients` | `users:read` | – | patients incl. `medicalNotes` (unpaginated) | 200 | ✓ | API-02, SEC-14 |
| 26 | PATCH | `/appointments/patients/:id/notes` | **`users:read`** | body `{adminNotes}` | `{id,fullName,medicalNotes}` | 200, 404 | ✗ | SEC-07, BUG-07 |
| 27 | GET | `/appointments/users/all` | role `admin` | – | **all users incl. `resetToken`** | 200 | ✗ | SEC-04, API-07 |
| 28 | POST | `/appointments` | `appointments:write` | body `{dentistId,serviceId,date,startTime,notes}` **unvalidated** | Appointment (populated) | 201, 400, 404, 409, **500 after commit** | ✓ | BUG-01..06, BUG-04 |
| 29 | POST | `/appointments/admin` | `appointments:manage` | body `{patientId,…,adminNotes}` | Appointment | 201, 400, 404, 409 | ✗ (hook unused) | BUG-15 |
| 30 | GET | `/appointments/my` | authenticated | query `upcoming` | Appointment[] (unpaginated) | 200 | ✓ | API-02, PERF-03 |
| 31 | GET | `/appointments` | `appointments:manage` | query `date,dentist,status,from,to` | Appointment[] (unpaginated) | 200 | ✓ | SEC-03, API-02 |
| 32 | GET | `/appointments/:id` | owner or staff | – | Appointment (+patient `medicalNotes`) | 200, 403, 404, 500 | ✓ | BUG-12 |
| 33 | PATCH | `/appointments/:id/cancel` | owner (policy window) or staff | body `{reason}` | Appointment | 200, 400, 403, 404 | ✓ | BUG-05, BUG-11 |
| 34 | PATCH | `/appointments/:id/confirm` | `appointments:manage` | – | Appointment | 200, 404 | ✓ | BUG-05 |
| 35 | PATCH | `/appointments/:id/complete` | `appointments:manage` | – | Appointment | 200, 404 | ✓ | BUG-05 |

Front-end → API mapping lives in `apps/web/src/hooks/**`, `apps/web/src/providers/AuthProvider.tsx` and `apps/web/src/lib/api.ts`. Eleven endpoints (#1, 12–14, 17, 19–21, 23, 26, 27) are never called by the web app, and #29 is wrapped by `useAdminBookAppointment`, which no component uses. Admins therefore have no UI to create or edit services, dentists or hours, to book for a patient, or to write notes.

## 6. Data model inventory

MongoDB has no foreign keys. "Ref" means an ObjectId that is **not** enforced.

| Collection | Fields (type, constraints) | Refs | Indexes | Observations |
|---|---|---|---|---|
| `users` (`models/User.js`) | fullName String req · email String req **unique** lowercase · phone String req · password String req `select:false` · roles [String] enum patient/receptionist/admin · dateOfBirth Date · medicalNotes String · resetToken String · resetTokenExpiry Date · timestamps | – | `_id`, `email_1` (unique) | `resetToken` is not `select:false` (SEC-04). `medicalNotes` is shared (BUG-07) |
| `services` (`models/Service.js`) | name req · slug req **unique** · description req · durationMinutes Number ≥15 · priceEstimate Number ≥0 · icon · category enum (6) · isActive · timestamps | – | `_id`, `slug_1` | Money as float (DB-06) |
| `dentists` (`models/Dentist.js`) | fullName · specialty · bio · avatarUrl · yearsExperience · rating 0–5 (default 4.5) · isActive · workingDays [{day 0–6, startTime String, endTime String, slotMinutes Number default 30}] · services [ObjectId] · timestamps | services → `services` | `_id` | `slotMinutes` has no minimum (SEC-09). Times are free strings |
| `appointments` (`models/Appointment.js`) | patient · dentist · service (ObjectId req) · date String · startTime String · endTime String · status enum (5) · notes · adminNotes · cancellationReason · confirmedAt · cancelledAt · timestamps | patient → users, dentist → dentists, service → services | `_id`, **`{dentist,date,startTime}` unique** | Unique index includes cancelled rows (BUG-01). Zone-less strings (DB-02) |
| `blockedslots` (`models/BlockedSlot.js`) | dentist req · date String · startTime · endTime · reason · timestamps | dentist → dentists | `_id` | Read by availability but never written by any endpoint |

Verified on the seeded database: `db.appointments.getIndexes()` returns only `_id` and `{dentist,date,startTime}`.

## 7. Configuration & secrets inventory

| Variable | Where read | Default if unset | Risk |
|---|---|---|---|
| `PORT` | `server.js:18` | `5000` | – |
| `MONGODB_URI` | `config/db.js:4`, `seed.js` via `db.js` | `mongodb://127.0.0.1:27017/ibtisama-clinic` (no auth, no TLS) | SEC-14 |
| `JWT_SECRET` | `utils/jwt.js:4,10` | **`'dev-secret'`** | **SEC-01** |
| `JWT_EXPIRES_IN` | `utils/jwt.js:5` | `7d` | SEC-06 |
| `CLIENT_URL` | `server.js:22`, `authController.js:134` | `http://localhost:3000` (CORS); `undefined` in reset links | reset link becomes `undefined/reset-password/...` if unset |
| `AUTO_CONFIRM` | `appointmentController.js:65` | false | – |
| `CANCEL_HOURS_BEFORE` | `appointmentController.js:222` | `24` | – |
| `SMTP_HOST/PORT/USER/PASS` | `utils/email.js:4-9` (**at import time**) | `smtp.example.com:587` | **BUG-08** |
| `EMAIL_FROM` | `utils/email.js:43,66` | clinic noreply | – |
| `NODE_ENV` | `authController.js:62,84` (cookie `secure`) | undefined → cookie not `Secure` | not in `.env.example`; SEC-14 |
| `NEXT_PUBLIC_API_URL` | `apps/web/src/lib/api.ts:3` | `http://localhost:5000/api` | public by design; contains no secret ✓ |

Secrets scan: `git log --all -p` grepped for keys, passwords, connection strings with credentials, private keys and AWS keys. The only hits are the **documented demo password `password123`** (`README.md:39-41`, `apps/api/src/seed.js:100`) and placeholder text in `.env.example`. No `.env`, database dump or credential file was ever committed. gitleaks and trufflehog are not installed on the audit machine; [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) task **P5-02** adds gitleaks to CI. No history rewrite is needed. If the demo accounts were ever created on a shared or production database, rotate those passwords (P0-05).

## 8. Tool results

| Tool | Target | Result |
|---|---|---|
| `tsc --noEmit` | `apps/web` | ✅ 0 errors |
| `eslint` (repo config: `next/core-web-vitals` + `next/typescript`) | `apps/web` | ❌ **5 errors, 2 warnings** (CQ-06) |
| `eslint` (`eslint:recommended`, no repo config exists) | `apps/api` | ✅ 0 errors; 12 `no-console` warnings (no logger, OPS-05) |
| `npm run build -w @ibtisama/web` | web | ❌ **fails**: `--use-system-ca is not allowed in NODE_OPTIONS` (OPS-03) |
| `next build` (without the flag) | web | ✅ 21 routes; total client JS **2.67 MB raw / 723 KB gz** |
| `npm audit` | monorepo (521 packages) | ⚠️ **not run**: the registry audit endpoint returned an error twice from the audit machine. Installed versions: express 4.22.2, mongoose 8.24.0, jsonwebtoken 9.0.3, bcryptjs 2.4.3, joi 17.13.3, nodemailer 6.10.1, next 16.2.1, react 19.2.4, axios 1.17.0. Run in CI (P5-02) |
| gitleaks / trufflehog | history | not installed; manual `git log -p` scan done (§7) |
| MongoDB `explain` | seeded DB | `GET /appointments/my` and the dashboard query are **COLLSCAN** (PERF-03) |
| MySQL 8.0.46 `EXPLAIN ANALYZE` | proposed schema, 60 000 rows | index plans 100–1000× fewer rows read (DB section, MYSQL_MIGRATION §6) |

ESLint output (web):

```
error   apps/web/src/app/book/page.tsx:43                 react-hooks/set-state-in-effect
error   apps/web/src/app/services/[id]/page.tsx:33        react-hooks/static-components
error   apps/web/src/components/cards/ServiceCard.tsx:29  react-hooks/static-components
error   apps/web/src/components/layout/Navbar.tsx:26      react-hooks/set-state-in-effect
error   apps/web/src/providers/AuthProvider.tsx:39        react-hooks/set-state-in-effect
warning apps/web/src/app/admin/appointments/page.tsx:11   @typescript-eslint/no-unused-vars ('X')
warning apps/web/src/proxy.ts:7                           @typescript-eslint/no-unused-vars ('_request')
```

---

## 9. Findings

Format: **ID | Severity | Category | File:Line**, then Evidence, Impact, Fix, Effort (S ≤ 1 day, M ≤ 1 week, L > 1 week). "✅ Verified" means reproduced against the running system (commands in Appendix A). "Code-verified" means confirmed by reading the code path end to end but not executed. "Suspected" means not verified.

### 9.1 Security

<a id="sec-01"></a>
#### SEC-01 | Critical | AuthN / secrets | `apps/api/src/utils/jwt.js:4`, `:10`
**Evidence.**
```js
const secret = process.env.JWT_SECRET || 'dev-secret';
```
There is no startup check, and `NODE_ENV=production` does not change it.
**Impact.** If `JWT_SECRET` is missing (forgotten env var, a container started without the `.env` file, a typo in the name), every token is signed with a secret published in this repository. Anyone can mint `{"roles":["admin"]}` and get full admin access. ✅ **Verified**: with `NODE_ENV=production` and no `JWT_SECRET`, a token forged offline with `dev-secret` returned `200` on `GET /api/appointments/users/all` with every user record (A-S1).
**Fix.** Central config with fail-fast validation, a pinned algorithm, and issuer/audience claims:
```js
// apps/api/src/config/env.js
import 'dotenv/config';
import Joi from 'joi';
const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(5000),
  MONGODB_URI: Joi.string().uri({ scheme: ['mongodb', 'mongodb+srv'] }).required(),
  JWT_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL: Joi.string().default('15m'),
  CLIENT_URL: Joi.string().uri().required(),
  // …
}).unknown(true);
const { error, value } = schema.validate(process.env, { abortEarly: false });
if (error) { console.error(`Invalid configuration: ${error.message}`); process.exit(1); }
export const env = Object.freeze(value);
```
```js
// apps/api/src/utils/jwt.js
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
const OPTS = { algorithm: 'HS256', issuer: 'ibtisama-api', audience: 'ibtisama-web' };
export const signToken = (payload) => jwt.sign(payload, env.JWT_SECRET, { ...OPTS, expiresIn: env.JWT_ACCESS_TTL });
export const verifyToken = (token) => jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'], issuer: OPTS.issuer, audience: OPTS.audience });
```
Generate the secret with `openssl rand -base64 48`. Rotating it logs everyone out, which is acceptable. **Effort: S.**

<a id="sec-02"></a>
#### SEC-02 | High | Session management | `apps/api/src/controllers/authController.js:67`, `:89`; `apps/web/src/providers/AuthProvider.tsx:44`, `:50`; `apps/web/src/lib/api.ts:11-19`
**Evidence.** Login and register return the JWT in the JSON body. The web app stores it with `localStorage.setItem('token', …)` and sends it as `Authorization: Bearer` on every request. The httpOnly cookie is set as well but is redundant.
**Impact.** Any XSS, a malicious browser extension or a compromised npm dependency in the front end can read a token that is valid for **7 days** and cannot be revoked (SEC-06). Because the token is also in JS, the httpOnly cookie provides no protection.
**Fix.** Use cookie-only sessions served first-party (full design in FEATURE_GAP F-02):
1. Proxy the API through Next.js so cookies are same-origin:
   ```ts
   // apps/web/next.config.ts
   async rewrites() { return [{ source: '/api/:path*', destination: `${process.env.API_ORIGIN}/api/:path*` }]; }
   ```
2. Stop returning `token` in JSON. Remove every `localStorage` use and the request interceptor in `lib/api.ts`. Set `baseURL: '/api'`.
3. Use a 15-minute access cookie (`httpOnly; Secure; SameSite=Lax; Path=/api`) and a rotating refresh cookie (`SameSite=Strict; Path=/api/auth`).

**Breaking change:** the login/register response loses `data.token`; the front end is updated in the same PR (P1-06). **Effort: M.**

<a id="sec-03"></a>
#### SEC-03 | High | Injection (NoSQL) / enumeration | `apps/api/src/controllers/authController.js:120-137`; `serviceController.js:23`; `appointmentController.js:191-197`; `dentistController.js:34`
**Evidence.**
```js
const { email } = req.body;              // not validated: may be an object
const user = await User.findOne({ email });
if (!user) { sendSuccess(res, null, 'إذا كان البريد مسجلاً، ستصلك رسالة إعادة التعيين'); return; }
…
sendSuccess(res, null, 'تم إرسال رابط إعادة تعيين كلمة المرور');   // different message
```
Mongoose `sanitizeFilter` is not enabled (`grep sanitizeFilter` finds nothing). Express's default "extended" query parser turns `?category[$ne]=x` into `{ $ne: 'x' }`.
**Impact.** ✅ **Verified** (A-S2):
- `{"email":{"$regex":"^admin@"}}` matches the admin and returns the "link sent" message.
- `{"email":{"$regex":"^nobody"}}` returns the neutral message.

An anonymous attacker can therefore recover **every registered email address character by character**. Each matching probe also **overwrites that user's real reset token**, so the attacker can disrupt anyone's password reset. The reset link (containing the object-as-email) is printed to the server log. In list filters, `GET /api/services?category[$ne]=x` returned all 8 services instead of the 2 in a category. Staff-only filters (`dentist`, `status`, `date`) accept operators the same way.
**Fix.**
```js
// apps/api/src/config/db.js: defence in depth for every query
mongoose.set('sanitizeFilter', true);    // wraps $-objects in user input with $eq
// apps/api/src/server.js
app.set('query parser', 'simple');       // no nested objects from query strings
```
```js
// authController.forgotPassword: validate like every other auth endpoint
const { error, value } = Joi.object({ email: Joi.string().email().max(254).required() }).validate(req.body);
if (error) throw new ApiError(400, error.details[0].message);
// … always respond 202 with ONE message, and send the email from a background job (F-01)
```
**Effort: S.**

<a id="sec-04"></a>
#### SEC-04 | High | Password reset | `apps/api/src/utils/jwt.js:14-16`; `models/User.js:16-17`; `authController.js:129-158`; `utils/email.js:60-62`; `appointmentController.js:317-319`
**Evidence.**
```js
export function generateResetToken() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
```
- The token is stored in plain text in `users.resetToken`.
- It is compared with `!==`, which is not constant time.
- The URL carries `userId` (`/reset-password/:userId/:token`).
- Success does not invalidate existing sessions.
- With no `SMTP_USER`, the full reset URL is `console.log`ged.
- `GET /appointments/users/all` returns `resetToken` because the field is not `select:false`.

**Impact.**
- `Math.random` is not a cryptographic RNG; V8's xorshift128+ state can be recovered from observed outputs, and `Date.now()` adds almost no entropy.
- Anyone with database read access, log access or an admin session can take over any account by using its live token. ✅ **Verified**: after a probe, the admin's token (`eppjs9xcdu8mxhbl617`) appeared both in the API log and in the admin `/users/all` response (A-S2).
- A user who resets their password because they suspect compromise does not lock the attacker out.

**Fix.** Implement F-01 (FEATURE_GAP_ANALYSIS §4):
```js
import crypto from 'node:crypto';
export const newResetToken = () => {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, hash: crypto.createHash('sha256').update(token).digest('hex') };
};
```
Store only `hash` with a 30-minute expiry and single use. Look tokens up by hash (`resetTokenHash`, `select:false`). On success, `$inc: { tokenVersion: 1 }` (SEC-06). Never log tokens. Exclude secrets from `getUsers` with an explicit DTO. **Effort: S.**

<a id="sec-05"></a>
#### SEC-05 | High | Brute force / abuse | `apps/api/src/server.js:20-35` (no limiter anywhere)
**Evidence.** No rate-limiting or lockout middleware exists. ✅ **Verified**: 25 consecutive wrong-password logins for `admin@ibtisama.com` all returned `401` with no throttling (A-S4).
**Impact.**
- Online password guessing is unthrottled; the minimum length is 6 (SEC-13).
- Reset-email bombing and booking spam are unthrottled.
- Enumeration via SEC-03/SEC-12 runs at full speed.

**Fix.** See §9.3 for the full limiter design. **Effort: S.**

<a id="sec-06"></a>
#### SEC-06 | High | Session revocation & stale authorization | `authController.js:58`, `:80`, `:92-95`; `middlewares/auth.js:15`, `:43`; `utils/jwt.js:5`
**Evidence.** The JWT payload is `{userId, roles}` with a 7-day TTL. `authorize()` trusts `req.user.roles` from the token. Logout only does `res.clearCookie('token')`.
**Impact.** ✅ **Verified**: a token used after `POST /auth/logout` still returned `200` on `/auth/profile` (A-S3). A dismissed receptionist or demoted admin keeps their role for up to 7 days. Stolen tokens can't be killed, and password resets don't evict attackers.
**Fix.**
- Add `tokenVersion` to users and put it in the token as `ver`.
- In `authenticate`, load `{roles, tokenVersion, disabledAt}` for `sub` (cache 60 s) and reject on mismatch.
- Shorten the access TTL to 15 min and add rotating refresh tokens (F-02).
- Logout revokes the refresh family. "Log out everywhere", password reset and role change all bump `tokenVersion`.

**Effort: M.**

<a id="sec-07"></a>
#### SEC-07 | Medium | Broken function-level authorization | `apps/api/src/routes/appointmentRoutes.js:25`; `config/permissions.js:3-10`
**Evidence.**
```js
router.patch('/patients/:id/notes', authenticate, authorize('users:read'), updatePatientNotes);
```
A *read* permission gates a *write*. The handler does not check that `:id` is a patient. Receptionists also hold `appointments:write` and can `POST /appointments` with themselves as the patient. Two mechanisms coexist: `authorize()` and `requireRole()` (`auth.js:51-62`, used once at `appointmentRoutes.js:26`).
**Impact.** ✅ **Verified**: a receptionist wrote "medical notes" onto the **admin** account (A-S7). Permissions don't mean what they say, so any review of the permission map is misleading.
**Fix.**
- Introduce `patients:notes:write` (or `clinical:write`) and use it on this route.
- Verify the target has the `patient` role.
- Remove `requireRole` and express everything as permissions (matrix in F-05).
- Add a test per route asserting the permission it requires (P5-01).

**Effort: S.**

<a id="sec-08"></a>
#### SEC-08 | Medium | HTTP security headers | `apps/api/src/server.js:17-27`; `apps/web/next.config.ts:3-13`
**Evidence.** ✅ **Verified** with `curl -I`. The API sends `X-Powered-By: Express` and no HSTS, CSP, `X-Content-Type-Options`, `X-Frame-Options` or `Referrer-Policy`. The web app sends `X-Powered-By: Next.js` and none of these either (A-H0, A-H1).
**Impact.** Clickjacking of the admin UI and booking flow, MIME sniffing, and full-URL referrer leaks. Reset links carry tokens in the path, so the full URL leaks to third-party image hosts (Unsplash) via `Referer`. No CSP means no second line of defence against XSS, and XSS is fatal here because of SEC-02.
**Fix.** Exact configuration in §9.4. **Effort: S.**

<a id="sec-09"></a>
#### SEC-09 | High | Denial of service via unvalidated configuration | `apps/api/src/utils/slots.js:27`; `controllers/dentistController.js:18-25`; `models/Dentist.js:8`
**Evidence.**
```js
for (let t = start; t + serviceDuration <= end; t += step) { … slots.push(…) }   // step = workingDay.slotMinutes
```
```js
slotMinutes: Joi.number().default(30),    // 0, negative or 0.0001 accepted; times are free strings
```
**Impact.** ✅ **Verified** (A-S9): an admin saved `slotMinutes: 0` (`200`). Then **one anonymous request** to `GET /api/dentists/:id/availability` pinned the event loop and grew memory until the process died with `FATAL ERROR: … JavaScript heap out of memory`. The same path is reachable from the public booking page (`/slots/available`). A typo in the admin form, or a compromised admin account, takes the whole clinic offline, and the crash repeats whenever anyone opens that dentist's calendar. Malformed times (`"9:00"`, `"25:99"`) silently produce no slots.
**Fix.**
```js
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const workingDay = Joi.object({
  day: Joi.number().integer().min(0).max(6).required(),
  startTime: Joi.string().pattern(HHMM).required(),
  endTime: Joi.string().pattern(HHMM).required(),
  slotMinutes: Joi.number().integer().valid(10, 15, 20, 30, 45, 60).default(30),
}).custom((v, h) => (v.endTime > v.startTime ? v : h.error('any.invalid')));
```
Add the same bounds to the Mongoose schema (`min: 5, max: 240`) and a defensive guard in `generateSlots`: `if (!(step > 0)) throw new Error('invalid slotMinutes')`. Cap the iteration count at 24 × 60 / 5 = 288. **Effort: S.**

<a id="sec-10"></a>
#### SEC-10 | Medium | Regex injection / ReDoS | `apps/api/src/controllers/serviceController.js:24`, `:71`; `dentistController.js:33`
**Evidence.** `filter.name = { $regex: q, $options: 'i' }` uses the raw query string. ✅ **Verified**: `GET /api/services?q=(` returns `500` with `MongoServerError: Regular expression is invalid` in the log (A-E1).
**Impact.** Attacker-controlled regular expressions run inside MongoDB. Catastrophic patterns such as `(a+)+$` against long names burn database CPU (ReDoS against the database is *Suspected*, not measured). Errors leak as 500s.
**Fix.**
```js
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const q = Joi.string().trim().max(50);           // validate first
if (value.q) filter.name = { $regex: escapeRegex(value.q), $options: 'i' };
```
On MySQL use `name LIKE CONCAT('%', ?, '%')` with `%`/`_` escaped. **Effort: S.**

<a id="sec-11"></a>
#### SEC-11 | Medium | Open redirect | `apps/web/src/app/login/page.tsx:19`, `:21-25`, `:35`
**Evidence.**
```ts
const redirect = searchParams.get('redirect') || '/';
useEffect(() => { if (!isLoading && isAuthenticated) router.replace(redirect); }, …);
```
Code-verified against `node_modules/next/dist/client/components/app-router-instance.js`: `push`/`replace` only block `javascript:` URLs. A URL with another origin is flagged `isExternalUrl` and navigated with `location.assign`.
**Impact.** `https://clinic/login?redirect=https://evil.example/login` sends a user who just signed in, or **any already signed-in user immediately**, to an attacker page that looks like the clinic. This is a convincing phishing vector because the link starts with the real domain.
**Fix.**
```ts
function safeRedirect(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}
const redirect = safeRedirect(searchParams.get('redirect'));
```
**Effort: S.**

<a id="sec-12"></a>
#### SEC-12 | Low | Account enumeration | `authController.js:54`, `:74-78`, `:124-137`
**Evidence.** ✅ **Verified**:
- Login for an unknown email answers in **≈ 2–3 ms**, while a known email answers in **≈ 260 ms** (bcrypt runs only for existing users; A-S5).
- Register returns `409 "email already registered"`.
- Forgot-password returns different messages (SEC-03).

**Impact.** A list of registered patients is itself sensitive for a medical clinic: it reveals who is a patient.
**Fix.**
- Run `bcrypt.compare` against a constant dummy hash when the user is missing.
- Forgot-password always returns `202` with one message.
- Registration: accept the trade-off (a common UX choice) but rate-limit it (§9.3). Better, with email verification (F-03), always answer "check your inbox" and email the existing owner instead.

**Effort: S.**

<a id="sec-13"></a>
#### SEC-13 | Medium | Password policy | `authController.js:22`, `:144`; `apps/web/src/lib/validation.ts:12`, `:39`
**Evidence.** Minimum 6 characters and no maximum. `bcryptjs` silently ignores bytes beyond 72.
**Impact.** Weak passwords combined with no rate limit (SEC-05) make online guessing practical. Very long passphrases are silently truncated.
**Fix.** Minimum 10 characters; maximum 72 **bytes** (`Buffer.byteLength(pw) <= 72`). Optionally reject the top 10k breached passwords (a static list, no network call). Share the schema with the web app (P2-03). **Effort: S.**

<a id="sec-14"></a>
#### SEC-14 | Medium | Data protection (health data) | `models/User.js:15`; `appointmentController.js:173`, `:300-315`; `config/db.js:4`; `authController.js:62`, `:84`
**Evidence.**
- Medical notes are stored in plain text.
- They are returned in `GET /appointments/:id` (populated `patient.medicalNotes`) and in the full patient list for every receptionist.
- The default DB URI has no TLS or auth.
- The cookie is `Secure` only when `NODE_ENV=production`, which `.env.example` doesn't set.
- There is no HSTS.

**Impact.** Health data is "sensitive data" under Saudi PDPL and HIPAA/GDPR-style regimes. A database dump, a backup leak or an over-privileged staff account exposes it in clear text.
**Fix.**
- **In transit:** TLS everywhere (nginx + HSTS, §9.4). DB connections with TLS (`tls=true` / `ssl: { ca }`). `NODE_ENV=production` mandatory in `env.js`.
- **At rest:** volume/disk encryption from the host or provider, plus **field-level encryption** for clinical fields (AES-256-GCM with a key from a KMS or secret manager and a key ID stored per value). Code sketch in IMPLEMENTATION_PLAN P4-08.
- **Minimisation:** do not populate `medicalNotes` in appointment responses; serve clinical data only from dedicated, audit-logged endpoints (F-14, F-27).

**Effort: M.**

<a id="sec-15"></a>
#### SEC-15 | High | Operational security | `apps/api/src/seed.js:98-124`, `:173-175`; `README.md:39-41`
**Evidence.** `await Promise.all([User.deleteMany({}), Service.deleteMany({}), Dentist.deleteMany({})])` runs with no environment check, and creates `admin@ibtisama.com / password123`. The credentials are printed and documented in the README. Appointments are not deleted, so they become orphans.
**Impact.** `npm run seed` pointed at production (one wrong `MONGODB_URI`) **deletes every patient account** and installs an admin with a publicly known password.
**Fix.** Split into `seed:demo`, which refuses unless `NODE_ENV=development` and the DB name ends with `-dev` or `-test`, and `create-admin`, an interactive CLI that requires a strong password and forces MFA later (F-39). **Effort: S.**

<a id="sec-16"></a>
#### SEC-16 | Low | CSRF | `apps/api/src/middlewares/auth.js:7-8`; `server.js:26`
**Evidence.** The cookie token is accepted as an alternative to Bearer, with `SameSite=Lax`. ✅ **Verified**: `POST /api/auth/logout` with `Content-Type: text/plain` returns `200` (A-E2).
**Impact.** Today only logout CSRF is practical. Other mutations need a JSON body, and Lax cookies are not sent on cross-site POSTs. Once SEC-02 moves fully to cookies, CSRF defence must not depend on browser defaults alone.
**Fix.** Reject mutating requests whose `Content-Type` isn't `application/json` (`415`). Check `Origin` against `CLIENT_URL` on mutating requests. Use `SameSite=Strict` for the refresh cookie. **Effort: S.**

<a id="sec-17"></a>
#### SEC-17 | Low | HTML injection in email | `apps/api/src/utils/email.js:24-30`
**Evidence.** `${data.patientName}`, `${data.serviceName}` and `${data.dentistName}` are interpolated into HTML unescaped.
**Impact.** A patient can put markup in their own name. Emails are sent to themselves, but staff-entered dentist or service names reach every patient. This is low risk with clear hygiene value.
**Fix.** A tiny `escapeHtml()` on every interpolated value, or a templating library that escapes by default. **Effort: S.**

<a id="sec-18"></a>
#### SEC-18 | Low | Transport security (SMTP) | `apps/api/src/utils/email.js:6`
**Evidence.** `secure: false` without `requireTLS: true`.
**Impact.** STARTTLS can be stripped by an on-path attacker, exposing SMTP credentials and reset links.
**Fix.** `requireTLS: true` for port 587 (or `secure: true` on 465), plus `tls: { minVersion: 'TLSv1.2' }`. **Effort: S.**

<a id="sec-19"></a>
#### SEC-19 | Medium | Security logging & audit trail | `apps/api/src/middlewares/errorHandler.js:16`; whole API
**Evidence.** The only logging is `console.log` banners and `console.error(err)`. Nothing records logins, failures, role changes, appointment transitions, or reads and writes of medical notes.
**Impact.** No way to detect brute force, investigate a leak or answer "who changed this allergy note". `console.error(err)` prints full error objects, which can include request-derived values (the reset URL in A-S2 was printed this way).
**Fix.**
- `pino` + `pino-http` with request IDs and `redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token']`.
- An `audit_logs` table/collection written from services (F-27).
- Alerts on login-failure spikes.

**Effort: M.**

<a id="sec-20"></a>
#### SEC-20 | Low (unverified) | Dependencies | `package-lock.json`, `apps/*/package.json`
**Evidence.** `npm audit` could not run from the audit machine (§8). Dependencies use caret ranges with a committed lockfile, which is good.
**Fix.** Run `npm audit --omit=dev --audit-level=high` in CI (P5-02), enable Dependabot or Renovate with grouped weekly PRs, and pin `next` and `react` exactly (already done). **Effort: S.**

> Also checked and **not** a finding:
> - CORS: one exact origin; preflight from `https://evil.example` does not echo it back (A-E2).
> - Mass assignment: `roles` in the register body is rejected with `400` (A-S6).
> - Appointment IDOR: another patient gets `403` on read and cancel (A-S8).
> - No `dangerouslySetInnerHTML`, `eval` or `innerHTML` in the web app.
> - `NEXT_PUBLIC_API_URL` holds no secret.

### 9.2 Bugs & correctness

<a id="bug-01"></a>
#### BUG-01 | High | Booking | `apps/api/src/models/Appointment.js:25`
**Evidence.** `appointmentSchema.index({ dentist: 1, date: 1, startTime: 1 }, { unique: true });` counts **cancelled** rows, while availability (`appointmentController.js:24`) ignores them.
**Repro.** ✅ Book Sunday 09:00, cancel it, then fetch availability: 09:00 shows `available: true`. Booking it returns `409 "هذا الموعد محجوز بالفعل"` (A-B1).
**Impact.** Every cancellation permanently removes a bookable slot. Patients see free times they can never take, and the front desk sees phantom conflicts.
**Fix (MongoDB, now).**
```js
appointmentSchema.index(
  { dentist: 1, date: 1, startTime: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['pending', 'confirmed', 'completed', 'no_show'] } } },
);
```
Deploy by dropping the old index (`db.appointments.dropIndex('dentist_1_date_1_startTime_1')`) and creating the partial one in a migration script, since `autoIndex` won't replace an existing index with the same key. **MySQL:** a generated `active_slot_starts_at` column that is `NULL` when cancelled, with a unique key on it (MYSQL_MIGRATION §5). **Effort: S.**

<a id="bug-02"></a>
#### BUG-02 | High | Booking race condition | `apps/api/src/controllers/appointmentController.js:60-78`, `:113-130`
**Evidence.** Check-then-insert with no transaction or lock: `computeAvailableSlots()` and then `Appointment.create()`. The unique index only catches identical start times, not overlaps.
**Repro.** ✅ Two concurrent requests for the same dentist: extraction 10:00–11:00 and check-up 10:30–11:00. **Both returned `201`** and both appointments are `confirmed` (A-B2). The same race reproduced on the proposed MySQL schema without a lock, and was eliminated with one (MYSQL_MIGRATION §6.3).
**Impact.** Double-booked dentists, patients turned away at the chair.
**Fix.** MongoDB (interim, requires a replica set, which Atlas always is): a transaction that first writes the dentist document so concurrent bookings for the same dentist conflict, then re-checks and inserts.
```js
await mongoose.connection.transaction(async (session) => {
  await Dentist.updateOne({ _id: dentistId }, { $inc: { bookingSeq: 1 } }, { session }); // write-lock dentist
  const clash = await Appointment.exists({
    dentist: dentistId, date, status: { $ne: 'cancelled' },
    startTime: { $lt: endTime }, endTime: { $gt: startTime },
  }).session(session);
  if (clash) throw new ApiError(409, 'هذا الموعد غير متاح');
  await Appointment.create([{ /* … */ }], { session });
});
```
MySQL (target): `SELECT … FOR UPDATE` on the dentist row, overlap check, insert, commit, in a **READ COMMITTED** transaction (MYSQL_MIGRATION §6.3). Under MySQL's default REPEATABLE READ, one plain read placed before the lock is enough to break it: in a 20-request test, 5 overlapping bookings were created instead of 1. **Effort: M** (needs a replica set in dev; docker-compose provides one).

<a id="bug-03"></a>
#### BUG-03 | Medium | Booking in the past / time zone | `appointmentController.js:51-52`; `apps/web/src/lib/utils.ts:31-33`
**Evidence.** `const today = new Date().toISOString().split('T')[0]; if (date < today) …` compares dates only, and in **UTC**.
**Repro.** ✅ At 11:53 local time, booking today's 09:00 slot returned `201` (A-B4). Code-verified: between 00:00 and 03:00 Riyadh time, "today" is still yesterday in UTC, so yesterday's slots are bookable and the date picker allows yesterday.
**Impact.** Patients book slots that have already passed, and the dashboard shows ghost appointments.
**Fix.** A single clinic time zone (`CLINIC_TZ=Asia/Riyadh`). Compute "now" in that zone. Reject `startsAt < now + minLeadMinutes` and hide such slots in `generateSlots`. Make `getMinDate()` use the clinic zone as well (`Intl.DateTimeFormat('en-CA', { timeZone })`). **Effort: S.**

<a id="bug-04"></a>
#### BUG-04 | High | Error after commit (email in request path) | `appointmentController.js:86-97`, `:137-148`; `authController.js:135`
**Evidence.** The appointment is created and then `await sendAppointmentConfirmation(...)` runs. Any SMTP error propagates to the error handler.
**Repro.** ✅ With SMTP configured, booking returned **`500`** while the appointment **was persisted**. The user's retry then got **`409` "not available"** (A-B8).
**Impact.** Patients think booking failed, retry, are told the slot is taken, and call the clinic. Duplicate attempts or abandoned patients follow. The same applies to forgot-password, where a `500` also reveals that the account exists.
**Fix.** Never let notification failures fail the business operation. Short term: `sendAppointmentConfirmation(...).catch((err) => logger.error({ err }, 'confirmation email failed'))`. Target: enqueue a BullMQ job after commit with retries (F-19, P4-06). **Effort: S.**

<a id="bug-05"></a>
#### BUG-05 | Medium | Appointment state machine | `appointmentController.js:209-259`
**Evidence.** `confirm` and `complete` set the status unconditionally. `cancel` only rejects already-cancelled appointments.
**Repro.** ✅ (A-B5)
- Cancel 14:00–15:00, then another patient books 14:30. Staff confirming the cancelled 14:00 succeeds, and **both overlapping appointments are now `confirmed`**.
- A cancelled appointment can be marked `completed`.
- A completed one can be cancelled.

**Impact.** Double bookings via the admin UI, corrupted reports (no-show and completion rates), and confusing patient history.
**Fix.** One transition table enforced in the service layer. Re-confirming a cancelled appointment must go through the booking lock and overlap check.
```js
const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled', 'no_show'],
  completed: [], cancelled: [], no_show: [],
};
export function assertTransition(from, to) {
  if (!TRANSITIONS[from]?.includes(to)) throw new ApiError(409, `invalid_transition:${from}->${to}`);
}
```
**Effort: S.**

<a id="bug-06"></a>
#### BUG-06 | Medium | Booking validation | `appointmentController.js:54-62`; `dentistController.js:54-63`; `apps/web/src/app/book/page.tsx:26-27`, `:35`, `:40`, `:207`
**Evidence.**
- Neither booking nor availability checks that the dentist offers the service (`dentist.services`).
- Availability doesn't check `dentist.isActive`.
- In the wizard, a dentist pre-selected via `?dentist=` stays selected after choosing a service that dentist doesn't offer. `selectedDentist` is then `undefined`, and the confirmation text reads "… مع undefined …".

**Repro.** ✅ Whitening booked with the oral surgeon, who doesn't offer it: `201` (A-B3).
**Impact.** Wrong clinician and wrong duration booked. The surgery's schedule fills with services they don't perform.
**Fix.** In the booking service: `if (!dentist.services.some((s) => s.equals(serviceId))) throw new ApiError(422, 'dentist_does_not_offer_service')`. Use the same check in availability. In the wizard, clear `dentistId` when it isn't in the filtered list. **Effort: S.**

<a id="bug-07"></a>
#### BUG-07 | High | Data integrity (patient safety) | `models/User.js:15`; `authController.js:108`, `:114`; `appointmentController.js:293-298`; `apps/web/src/app/profile/page.tsx:73-76`
**Evidence.** The patient's profile form edits `medicalNotes`. The staff endpoint `PATCH /patients/:id/notes` writes `adminNotes` **into the same field** (`{ medicalNotes: adminNotes }`).
**Repro.** ✅ Reception saved "STAFF: penicillin allergy". The patient saved their profile with "none". The stored value is now **"none"** (A-B7).
**Impact.** Clinically relevant information (allergies) written by the clinic can be silently erased by the patient's next profile save, and the patient sees and edits staff notes.
**Fix.** Separate patient-reported history from staff-verified clinical alerts (F-14). As an immediate stop-gap: add a `staffNotes` field, point `updatePatientNotes` at it, exclude it from `sanitizeUser` for patients, and migrate existing values (they cannot be attributed reliably; flag them for review). **Effort: S** (stop-gap) / **M** (F-14).

<a id="bug-08"></a>
#### BUG-08 | High | Configuration loading order | `apps/api/src/server.js:1-15`; `apps/api/src/utils/email.js:3-10`
**Evidence.** `server.js` calls `dotenv.config()` on line 15, **after** its `import`s. ES-module imports are evaluated first, and `utils/email.js` (imported via routes → controllers) creates the nodemailer transport at module load, reading `SMTP_HOST`/`PORT`/`USER`/`PASS` while they are still undefined.
**Repro.** ✅ API started with a `.env` containing `SMTP_HOST=127.0.0.1`, `SMTP_PORT=2525` and credentials. The `.env` was loaded (the server listened on the `.env` `PORT`). The local SMTP sink received **no connection**, and the API log shows `getaddrinfo ENOTFOUND smtp.example.com` (A-B8).
**Impact.** In any deployment that configures SMTP through `.env`, which is what the README instructs, emails never send and **every booking returns `500`** (BUG-04).
**Fix.** Load configuration before anything else: `import 'dotenv/config'` as the **first** line of `server.js` (or use `node --env-file=.env`, available in Node ≥ 20.6). Build the transport lazily from the validated `env` module (SEC-01 fix). **Effort: S.**

<a id="bug-09"></a>
#### BUG-09 | Medium | Contract mismatch | `apps/web/src/app/profile/page.tsx:28`; `apps/api/src/controllers/authController.js:107`
**Evidence.** The form initialises `dateOfBirth` to `''` when unset and submits it. The API schema `Joi.date().allow(null)` rejects `''`.
**Repro.** ✅ `PUT /auth/profile` with `"dateOfBirth":""` returns `400 "dateOfBirth" must be a valid date` (A-B6).
**Impact.** Any patient without a date of birth (every new registration) cannot save **any** profile change, such as name or phone, until they enter a DOB.
**Fix.** API: `dateOfBirth: Joi.date().iso().max('now').allow(null, '').empty('')`. Web: send `undefined` for empty strings (`z.string().optional().transform(v => v || undefined)`). **Effort: S.**

<a id="bug-10"></a>
#### BUG-10 | Low | Reporting | `appointmentController.js:263`, `:271`; `apps/web/src/app/admin/page.tsx:26`
**Evidence.** `weekCount` counts `date >= weekAgo` with no upper bound, so all **future** appointments are included. The UI labels it "حجوزات هذا الأسبوع" (bookings this week). Code-verified.
**Impact.** Misleading KPI that grows with the booking horizon.
**Fix.** Bound to `[startOfWeek, endOfWeek]` in the clinic time zone. Decide whether "this week" means appointment dates or booking creation dates, and label it accordingly. **Effort: S.**

<a id="bug-11"></a>
#### BUG-11 | Medium | Time zone in cancellation policy | `apps/api/src/utils/slots.js:45-49`
**Evidence.** `new Date(`${date}T${startTime}:00`)` is parsed in the **server's** time zone, while `date`/`startTime` are clinic wall-clock values.
**Repro.** ✅ Same appointment (11 Dec 10:00 clinic time), same "now" (10 Dec 12:30 clinic time). With server `TZ=Asia/Riyadh`: 21.5 h left, cancel refused (correct). With `TZ=UTC`, the default in most containers: **24.5 h left, cancel allowed** (A-B9).
**Impact.** The cancellation policy shifts by the server's UTC offset. The same bug class affects BUG-03.
**Fix.** Convert clinic-local to an instant explicitly (`clinicLocalToUtc()` in MYSQL_MIGRATION §8 shows a dependency-free version), or store `startsAt` as a UTC instant (DB-02). **Effort: S.**

<a id="bug-12"></a>
#### BUG-12 | Medium | Error handling | `apps/api/src/middlewares/errorHandler.js:3-18`
**Evidence.** Only `ApiError`, Mongoose `ValidationError` and `E11000` are mapped. Everything else becomes `500`.
**Repro.** ✅ (A-E1)
- `GET /api/services/not-an-id` → `500` (CastError).
- A malformed JSON body → `500` (SyntaxError).
- A 150 KB body → `500` (PayloadTooLargeError, should be 413).
- `?q=(` → `500`.

**Impact.** Client mistakes look like server outages, so monitoring on 5xx becomes noise. Real outages hide in it.
**Fix.**
```js
if (err.type === 'entity.parse.failed') return problem(res, 400, 'invalid_json');
if (err.type === 'entity.too.large') return problem(res, 413, 'payload_too_large');
if (err.name === 'CastError') return problem(res, 400, 'invalid_id', { field: err.path });
```
Better still, validate `:id` params with Joi before they reach Mongoose (P2-03). **Effort: S.**

<a id="bug-13"></a>
#### BUG-13 | Low | Pagination | `apps/api/src/controllers/serviceController.js:26-35`
**Evidence.** `Math.min(50, parseInt(limit))`. `limit=0` gives `.limit(0)`, which means "no limit" in MongoDB, and `pages` is `Infinity`, serialised as `null`.
**Repro.** ✅ `?limit=0` returned all 8 services with `pages: null` (A-E1).
**Fix.** `limit: Joi.number().integer().min(1).max(50).default(20)`, `page: Joi.number().integer().min(1).default(1)`. **Effort: S.**

<a id="bug-14"></a>
#### BUG-14 | Low | Error messages | `errorHandler.js:12-14`
**Evidence.** Every duplicate key error answers "هذا الموعد محجوز بالفعل" (this appointment is already booked).
**Repro.** ✅ Creating a service with an existing slug returned that message (A-E1).
**Fix.** Map by `err.keyPattern`: `slug` → `slug_taken`, `email` → `email_taken`, appointment key → `slot_taken`. **Effort: S.**

<a id="bug-15"></a>
#### BUG-15 | Low | Staff booking validation | `appointmentController.js:100-149`
**Evidence.** Admin booking doesn't check: the date is not in the past, the service and dentist are active, the dentist offers the service, or `patientId` is actually a patient. Code-verified.
**Fix.** Route both booking paths through one `BookingService.book({ actor, patientId, … })` (CQ-01). **Effort: S.**

<a id="bug-16"></a>
#### BUG-16 | Low | Content inconsistency | `apps/web/src/lib/utils.ts:47`; `apps/api/src/seed.js:10-16`
**Evidence.** The contact page says Sun–Thu 09:00–17:00 and **Friday** 09:00–14:00. The seeded schedule is Sun–Wed 09:00–17:00 and **Thursday** 09:00–14:00, closed Friday (`day: 4` is Thursday).
**Fix.** Derive displayed hours from data (F-28). **Effort: S.**

<a id="bug-17"></a>
#### BUG-17 | Low | Stale availability after cancel | `apps/web/src/hooks/appointments/useAppointments.ts:67`; `providers/QueryProvider.tsx:11`
**Evidence.** Cancel invalidates `['my-appointments']` but not `['slots']`. `staleTime` is 60 s, so a just-freed slot appears taken for up to a minute. Code-verified.
**Fix.** `qc.invalidateQueries({ queryKey: ['slots'] })` on cancel. Use `staleTime: 0` for slot queries. **Effort: S.**

### 9.3 Rate limiting & abuse protection

Status: **none** (SEC-05). Recommended design. The new dependencies are justified: limits must hold across restarts and multiple instances, and Redis is also reused for jobs in P4-06.

| Endpoint class | Limit | Key | Response |
|---|---|---|---|
| `POST /auth/login` | 5 / min and 20 / hour | IP **and** lower-cased email (two limiters) | `429` + `Retry-After` |
| Per-account lockout | 10 failures in 15 min → 15 min lock, doubling | account | `423` with a neutral message |
| `POST /auth/register`, `/auth/password/*` | 3 / min, 10 / hour | IP (+ email) | `429` |
| `POST /appointments`, `/reschedule` | 10 / hour, 3 active future bookings per patient (policy, F-10) | user | `429` / `409` |
| Public GET (`/services`, `/dentists`, `/slots`) | 100 / min | IP | `429` |
| Everything else authenticated | 300 / min | user | `429` |

```js
// apps/api/src/middlewares/rateLimit.js
import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { redis } from '../infra/redis.js';

const store = (prefix) => new RedisStore({ prefix: `rl:${prefix}:`, sendCommand: (...a) => redis.call(...a) });
const handler = (req, res, _next, options) => {
  const retry = Math.ceil((req.rateLimit.resetTime - Date.now()) / 1000);
  res.set('Retry-After', String(Math.max(retry, 1)));
  res.status(options.statusCode).type('application/problem+json')
     .json({ type: 'about:blank', title: 'Too Many Requests', status: 429, code: 'rate_limited' });
};
const make = (prefix, windowMs, limit, keyGenerator) =>
  rateLimit({ windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false, store: store(prefix), handler, keyGenerator });

export const loginByIp = make('login-ip', 60_000, 5);
export const loginByAccount = make('login-acct', 60_000, 5, (req) => String(req.body?.email ?? '').toLowerCase());
export const sensitiveAuth = make('auth', 60_000, 3);
export const booking = make('booking', 3_600_000, 10, (req) => req.user.sub);
export const publicRead = make('read', 60_000, 100);
```
Required with it:
- `app.set('trust proxy', 1)` behind nginx, otherwise every client shares the proxy's IP.
- `express.json({ limit: '20kb' })`. The default is 100 KB; no endpoint needs more than ~2 KB.
- CAPTCHA (e.g. Cloudflare Turnstile) on register and forgot-password **only if** abuse appears after limits ship. Don't add it pre-emptively; it hurts conversion.
- Double booking is solved structurally (BUG-02), not by rate limits.

### 9.4 HTTP security headers

Verified current state (A-H0, A-H1): API `X-Powered-By: Express`; web `X-Powered-By: Next.js`; no security headers on either.

**API (Express)**: `helmet`. The JSON-only API needs the strictest CSP:
```js
import helmet from 'helmet';
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
  strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true, preload: false }, // enable preload only after verifying all subdomains are HTTPS
  referrerPolicy: { policy: 'no-referrer' },
  crossOriginResourcePolicy: { policy: 'same-site' },
  crossOriginOpenerPolicy: { policy: 'same-origin' },
}));
app.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }); // API responses carry PII
```

**Web (Next.js 16)**: static headers in `next.config.ts`, plus a nonce-based CSP in `src/proxy.ts`. In Next 16, `proxy.ts` replaces `middleware.ts`; the current file is a no-op.
```ts
// apps/web/next.config.ts
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-site' },
];
const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactCompiler: true,
  images: { remotePatterns: [{ protocol: 'https', hostname: 'images.unsplash.com' }] }, // unoptimized removed (PERF-02)
  async headers() { return [{ source: '/:path*', headers: securityHeaders }]; },
};
```
```ts
// apps/web/src/proxy.ts
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV !== 'production';
  const csp = [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'`,          // framer-motion writes inline styles
    `img-src 'self' data: blob: https://images.unsplash.com`,
    `font-src 'self'`,                            // next/font self-hosts Cairo
    `connect-src 'self'`,                         // API is proxied under /api (SEC-02)
    `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `object-src 'none'`,
    `upgrade-insecure-requests`,
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}
export const config = { matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico).*)' }] };
```
Notes:
- A nonce CSP forces dynamic rendering of every page; all pages are client-rendered today anyway.
- If PERF-02 makes public pages static, use a hash-based CSP for those routes or accept `'unsafe-inline'` scripts *only* on static marketing pages. Decide in P1-05.
- If the API is **not** proxied, add its origin to `connect-src`.

Verification (P1-05 acceptance):
```bash
curl -sI https://clinic.example/ | grep -iE 'strict-transport|content-security|x-frame|x-content-type|referrer|permissions|cross-origin|x-powered-by'
curl -sI https://clinic.example/api/health | grep -iE 'x-powered-by'    # must print nothing
```
Also run Mozilla Observatory; target A+ on the web origin.

### 9.5 Performance

<a id="perf-01"></a>
#### PERF-01 | High | Front-end bundle | `apps/web/src/lib/icons.ts:1-7`
**Evidence.** `import * as LucideIcons from 'lucide-react'` with a dynamic key lookup defeats tree-shaking. ✅ Measured on the production build:
- One chunk of **664 KB raw / 160 KB gz** containing **1,518 icon definitions** is loaded by `/`.
- An identical chunk is loaded by `/services`.

The seed uses 9 icons.

**Before/after (measured)**: built a scratch copy with an explicit 9-icon map. Repository not modified.

| Page | First-load JS (gz) before | After | Change |
|---|---|---|---|
| `/` | 448 KB | 291 KB | **−35%** |
| `/services` | 440 KB | 283 KB | **−36%** |
| All client JS | 723 KB | 396 KB | **−45%** |

**Fix.**
```ts
import { Activity, AlignCenter, Baby, Scissors, Search, Shield, Sparkles, Stethoscope, Sun, type LucideIcon } from 'lucide-react';
const SERVICE_ICONS: Record<string, LucideIcon> = { Activity, AlignCenter, Baby, Scissors, Search, Shield, Sparkles, Stethoscope, Sun };
export const getLucideIcon = (name: string): LucideIcon => SERVICE_ICONS[name] ?? Stethoscope;
```
Restrict `icon` in the service schema to these keys with `Joi.valid(...)`, so the admin can't pick an icon that falls back silently. **Effort: S.**

<a id="perf-02"></a>
#### PERF-02 | Medium | Rendering strategy | all `apps/web/src/app/**/page.tsx` (`'use client'`); `apps/web/next.config.ts:7`
**Evidence.** Every page, including home, services, dentists and their detail pages, is a client component that fetches after hydration. ✅ The prerendered HTML of `/services` contains **none** of the service names (A-H1). `images.unoptimized: true` serves full-size remote images. The comment cites Windows SSL issues, which the scripts' `--use-system-ca` already addresses.
**Impact.** Slow LCP on mobile (JS, then API, then render), no content for search engines or link previews (F-33), and wasted bandwidth on images.
**Fix.**
- Make public pages Server Components with `fetch(`${API}/services`, { next: { revalidate: 300 } })` and `generateMetadata`.
- Keep interactive parts (search box, booking wizard) as client islands.
- Re-enable image optimisation with `remotePatterns`.
- Hand the server-fetched data to React Query as `initialData` where the client also needs it.

**Effort: M.**

<a id="perf-03"></a>
#### PERF-03 | Medium | Missing indexes (current MongoDB) | `apps/api/src/models/Appointment.js:25`, `BlockedSlot.js`
**Evidence.** ✅ MongoDB `explain` on the seeded DB:
- `find({patient}).sort({date:-1,startTime:-1})` (`GET /appointments/my`) → **`COLLSCAN` + in-memory `SORT`**.
- `find({date, status:{$nin:['cancelled']}})` (dashboard) → **`COLLSCAN`**.
- The only secondary index is `{dentist,date,startTime}` (A-M1).

**Impact.** Fine with hundreds of documents. Linear in total history, so every patient page load and dashboard refresh scans all appointments ever made.
**Fix (MongoDB interim, justified by the queries above).**

| Index | Serves |
|---|---|
| `appointments {patient:1, date:-1, startTime:-1}` | `GET /appointments/my` (filter + sort, no in-memory sort) |
| `appointments {date:1, startTime:1}` | dashboard, admin list by date/range (sorted by date, startTime) |
| `appointments {dentist:1, date:1, startTime:1}` **partial** (BUG-01) | availability and booking (already exists; make it partial) |
| `blockedslots {dentist:1, date:1}` | availability |

Not recommended: an index on `status` alone (low cardinality, always combined with date), `users {roles, createdAt}` (staff list is small), or any index on `services`/`dentists` beyond the existing ones (tens of rows). The MySQL equivalents, with `EXPLAIN ANALYZE` proof, are in DB-05 and MYSQL_MIGRATION §6. **Effort: S.**

<a id="perf-04"></a>
#### PERF-04 | Low | Unbounded queries & heavy documents | `appointmentController.js:163-166`, `:200-206`, `:301-303`, `:318`
**Evidence.** No `limit` and no `.lean()` on list endpoints. Full Mongoose documents are hydrated and serialised (including `__v`). ✅ Verified unpaginated (A-P1).
**Fix.** Cursor or offset pagination (API-02), `.lean()`, and explicit projections. **Effort: S.**

<a id="perf-05"></a>
#### PERF-05 | Low | Request per keystroke | `apps/web/src/app/services/page.tsx:27`
**Evidence.** `onChange` updates the React Query key on every keystroke, so each character fires `GET /services?q=…`, an unanchored regex scan. Code-verified.
**Fix.** Debounce by 300 ms (`useDeferredValue` or a small `useDebounce`). The catalogue is small (≤ 50 services), so it could also be filtered client-side from one cached list. **Effort: S.**

<a id="perf-06"></a>
#### PERF-06 | Low | Redundant round-trips | `appointmentController.js:54-60`, `:12-17`
**Evidence.** `createAppointment` loads the service and dentist, then `computeAvailableSlots` loads both again and recomputes the whole day to validate one slot. That is 6 queries before the insert.
**Fix.** Load once, pass the documents in, and check just the requested interval (overlap query) inside the booking transaction. **Effort: S** (part of P2-02).

<a id="perf-07"></a>
#### PERF-07 | Low | Animation cost & accessibility | `framer-motion` across all cards and pages; `apps/web/src/lib/motion.ts:25`
**Evidence.** Every card and page animates on mount. `reducedMotionProps` is defined but unused.
**Fix.** `<MotionConfig reducedMotion="user">` in the root layout, and `LazyMotion` + `m` components to trim framer-motion's bundle share. Measure after PERF-01. **Effort: S.**

> **Not recommended:** Redis caching of available slots. They are cheap to compute (one indexed range query) and correctness-critical (a stale cache shows taken slots as free). Use HTTP caching for the catalogue instead: `Cache-Control: public, max-age=60, stale-while-revalidate=300` on `GET /services` and `/dentists`. Node needs no gunicorn-style WSGI server; run one Node process per container behind nginx and scale horizontally if ever needed.

### 9.6 Database: indexes, queries, integrity

<a id="db-01"></a>
#### DB-01 | Medium | Wrong unique constraint | `models/Appointment.js:25`
See BUG-01. Recorded here because it is a schema defect.

<a id="db-02"></a>
#### DB-02 | Medium | Zone-less date/time strings | `models/Appointment.js:8-10`; `models/BlockedSlot.js:6-8`; `models/Dentist.js:6-7`
**Evidence.** `date: 'YYYY-MM-DD'` and `startTime: 'HH:MM'` are stored as unvalidated strings. Ordering relies on lexicographic comparison, which happens to work only for zero-padded values.
**Impact.** Causes BUG-03 and BUG-11. `"9:00"` sorts after `"10:00"`. Range queries across midnight are impossible.
**Fix.** Store `startsAt`/`endsAt` as UTC instants plus a clinic time-zone setting, and convert at the edges. Done as part of the MySQL schema (`starts_at`/`ends_at DATETIME` in UTC); the API contract (`date`, `startTime`) is preserved by the repository layer. Interim: validate formats with Joi (P1-03). **Effort: M** (with Phase 3).

<a id="db-03"></a>
#### DB-03 | Medium | No referential integrity | all `ref:` fields
**Evidence.** Nothing prevents orphans. The seed script deletes users, services and dentists but not appointments (`seed.js:98`). Dentists reference services by id without checks. Code-verified.
**Impact.** Orphans crash the UI (`populated.patient.fullName` on `null`) and break reports. The migration must detect them (MYSQL_MIGRATION §8 pre-flight).
**Fix.** Foreign keys in MySQL. Until then, soft-delete only (already the case for services and dentists) and never hard-delete users with appointments. **Effort: M** (Phase 3).

<a id="db-04"></a>
#### DB-04 | Low | Validators skipped on update | `dentistController.js:100`; `serviceController.js:56`; `authController.js:114`; `appointmentController.js:295`
**Evidence.** `findByIdAndUpdate(id, value, { new: true })` runs without `runValidators: true`, so schema `min`/`max`/`enum` are not enforced on updates. Joi covers most fields, but not `adminNotes` (#26).
**Fix.** `mongoose.set('runValidators', true)` globally. **Effort: S.**

<a id="db-05"></a>
#### DB-05 | Low | Index plan for MySQL (justified by queries)
Proven with `EXPLAIN ANALYZE` on MySQL 8.0.46 with 60,000 appointments (MYSQL_MIGRATION §6):

| Index | Query it serves | With index | Without (`IGNORE INDEX`) |
|---|---|---|---|
| `UNIQUE (dentist_id, active_slot_starts_at)` | availability/overlap for one dentist-day; also enforces no duplicate active start | range scan, **16 rows, 0.08 ms** | full scan **60,000 rows, 24 ms** |
| `(patient_id, starts_at)` | "my appointments" newest first | **20 rows, 0.2 ms**, no sort | 39,457 rows, 45 ms |
| `(starts_at, status)` | admin day list, dashboard, reports | **covering range, 64 rows** | full scan + filesort |
| `UNIQUE users(email)`, `services(slug)`, `*(public_id)` | lookups by natural/public key | const lookup | – |
| FK indexes (`service_id`, `dentist_services(service_id)`) | FK checks; "dentists offering service X" | – | – |

Deliberately **not** added: `status` alone (cardinality 5), `(patient_id, status)` (patients have tens of rows; the `(patient_id, starts_at)` index already narrows to them), `(dentist_id, starts_at)` (redundant with the unique key above), or indexes on `services`/`dentists` columns (tables of tens of rows).

<a id="db-06"></a>
#### DB-06 | Low | Money as float | `models/Service.js:9`
**Fix.** `DECIMAL(10,2)` plus a `currency` column in MySQL. In JS, keep money as strings or integer halalas. **Effort: S.**

> Integrity rules adopted in the target schema: `NOT NULL` on required fields; `CHECK` constraints for ranges (duration 15–480, rating 0–5, slot 5–240, `end > start`); `ENUM`s for status, category and role; `ON DELETE RESTRICT` from appointments; `CASCADE` for owned child rows; UTC `DATETIME`; `created_at`/`updated_at` everywhere; soft delete (`is_active`) for catalogue entities. Full DDL in MYSQL_MIGRATION §5.

### 9.7 Code quality, Clean Code & SOLID

<a id="cq-01"></a>
#### CQ-01 | Medium | Layering (SRP / DIP) | `apps/api/src/controllers/appointmentController.js` (320 lines); `apps/api/src/server.js:40-52`
**Evidence.** Controllers parse HTTP input, enforce business rules (availability, policy windows, auto-confirm), query Mongoose directly, send email and shape responses. There are no services, repositories or DTOs. `server.js` connects and listens on import.
**Impact.**
- No unit tests are possible without a database.
- Swapping MongoDB for MySQL means rewriting every controller.
- Rules are duplicated (BUG-15) and drift.

**SOLID assessment.**

| Principle | Today | Target |
|---|---|---|
| **SRP** | Controllers do five jobs | Routes: HTTP only (validate → call service → map to DTO). Services: rules and transactions. Repositories: persistence |
| **OCP** | Email hard-wired into booking; roles are a static map | `NotificationChannel` interface (email/SMS/WhatsApp added as classes); permissions as data (F-05) |
| **LSP** | No class hierarchy (roles are an array on one `User`), which is the right call; nothing to violate | Keep it: a role is data, not a subclass |
| **ISP** | `utils/slots.js` mixes time maths with policy (`canCancelAppointment`) | `time.js` (pure), `availability.js` (slot generation), `policy.js` |
| **DIP** | Controllers import Mongoose models directly | Services receive repositories via `createApp({ repos, mailer, clock })`; tests pass in-memory fakes and a fixed `clock` |

**Fix.** Phase 2 of the plan (P2-01, P2-02) shows the exact folder layout and a worked `BookingService`. **Effort: L** (incremental, one resource at a time).

<a id="cq-02"></a>
#### CQ-02 | Medium | Duplication (DRY) | `dentistController.js:54-86` vs `appointmentController.js:12-32`; `authController.js:60-65` vs `:82-87`; `apps/web/src/lib/utils.ts:27-29` vs `apps/api/src/config/permissions.js:28-30`
Slot computation is implemented twice and exposed by three routes. Cookie options are written twice. `isStaff` is duplicated across apps. Enumerations (statuses, categories) are repeated in API and web. **Fix.** Single `AvailabilityService`, a `setAuthCookies()` helper, and a shared `packages/contracts` workspace with zod schemas and enums imported by both apps (P2-03). **Effort: M.**

<a id="cq-03"></a>
#### CQ-03 | Low | Magic values & scattered config
Examples: `7 * 24 * 60 * 60 * 1000` (`authController.js:64`, `:86`), `3600000` (`:131`), bcrypt cost `12` (`:56`, `:153`), page size `20` / `50`, status strings repeated in 10+ places, and `process.env` read in 6 files. **Fix.** `config/env.js` (SEC-01) and `domain/constants.js` (`APPOINTMENT_STATUS`, `BCRYPT_COST`, `RESET_TOKEN_TTL_MS`). **Effort: S.**

<a id="cq-04"></a>
#### CQ-04 | Low | Dead or misleading code
Unused:
- API: `optionalAuth` (`middlewares/auth.js:22`), `sendError` (`utils/apiResponse.js:8`).
- Web: `useProfile` (`hooks/auth/useAuth.ts:6`), `useAdminBookAppointment` (`hooks/appointments/useAppointments.ts:117`), `ApiResponse` (`lib/api.ts:29`), `reducedMotionProps` and `springSnappy` (`lib/motion.ts`), import `X` (`admin/appointments/page.tsx:11`).

Misleading: `apps/web/src/proxy.ts` is documented as a "Route guard proxy" but returns `NextResponse.next()` for every request, adding a hop without guarding anything. `apps/web/README.md` is the create-next-app boilerplate and mentions the Geist font, which isn't used. **Fix.** Delete, or wire up when the feature lands (the proxy becomes the CSP and auth gate, §9.4). **Effort: S.**

<a id="cq-05"></a>
#### CQ-05 | Low | API has no types, lint or format config
The web app is TypeScript-strict with ESLint, while the API is untyped JS with no ESLint or Prettier. **Fix.** At minimum, `eslint.config.js` (recommended + `eslint-plugin-n` + `no-console` error) and Prettier for both apps. Optional: migrate the API to TypeScript incrementally (`allowJs`, `checkJs` first). Shared zod contracts (CQ-02) give most of the type safety at a fraction of the cost. **Effort: S** (lint) / **L** (TS).

<a id="cq-06"></a>
#### CQ-06 | Medium | ESLint errors (React Compiler rules) | see §8
- `react-hooks/set-state-in-effect` (`Navbar.tsx:26`, `AuthProvider.tsx:39`, `book/page.tsx:43`): replace the `mounted` flag with `useSyncExternalStore` or render auth UI only after `isLoading` is false; derive wizard state from `searchParams` instead of copying it into state.
- `react-hooks/static-components` (`ServiceCard.tsx:29`, `services/[id]/page.tsx:33`): `getLucideIcon()` returns a component created during render as far as the compiler can tell. With the static map from PERF-01, render `<ServiceIcon name={service.icon} />`, a stable component that looks up the map.

`reactCompiler: true` is enabled, so these rules flag code the compiler may skip optimising. **Effort: S.**

<a id="cq-07"></a>
#### CQ-07 | Low | Front-end API typing & a11y
`ApiResponse<T>` exists but every hook re-declares `{ data: … }`. `Appointment.patient: User | string` forces `as` casts in 12 places. Accessibility gaps (unlabelled inputs, icon-only buttons, non-semantic modal) are detailed in FEATURE_GAP F-32. **Fix.** Typed client functions (`api.appointments.list(params): Promise<Page<AppointmentDTO>>`) generated from or checked against the shared zod contracts, and DTOs that always populate references. **Effort: M.**

### 9.8 API design

<a id="api-01"></a>
#### API-01 | Medium | Resource modelling & versioning
**Evidence.**
- Availability is exposed three times (inventory #17, #22, #23).
- User and patient resources live under `/appointments` (#25–27).
- Verbs appear in paths (`/cancel`, `/confirm`, `/complete`).
- Admin variants use `/admin/all` suffixes.
- Password reset is a separate router with `userId` in the path.
- There is no version prefix.

**Proposed `/api/v1` surface.** Old routes stay as thin aliases for one release with a `Deprecation` header.

| Proposed | Replaces |
|---|---|
| `GET /availability?dentistId&serviceId&date` | #17, #22, #23 |
| `GET /services`, `GET /services/:idOrSlug`; staff: `?includeInactive=true` | #9–11 |
| `GET /dentists`, `GET /dentists/:id`; staff: `?includeInactive=true` | #15, #16, #18 |
| `GET /patients`, `GET /patients/:id`, `PATCH /patients/:id/clinical-notes` | #25, #26 |
| `GET /users`, `PATCH /users/:id` (roles, disable) | #27 |
| `GET /me`, `PATCH /me`, `GET /me/appointments` | #5, #6, #30 |
| `POST /appointments` (patient self, or staff with `patientId`) | #28, #29 |
| `PATCH /appointments/:id` `{action}` or `POST /appointments/:id/transitions` | #33–35 |
| `POST /auth/password/forgot`, `POST /auth/password/reset {token,password}` | #7, #8 |
| `GET /health/live`, `GET /health/ready` | #1 |

**Effort: M.**

<a id="api-02"></a>
#### API-02 | Medium | Pagination, filtering, sorting
**Evidence.** Four list endpoints are unbounded (A-P1). `/dentists` has a fixed page size of 20 and no `pages`. `/services` has `page`/`limit` with the BUG-13 bypass.
**Fix.** One convention: `?page=1&limit=20&sort=-startsAt&status=confirmed&from=2026-12-01&to=2026-12-31` returns `{ data: [...], meta: { page, limit, total } }`. Validate every query parameter (allowlists for `sort` fields). **Effort: S.**

<a id="api-03"></a>
#### API-03 | Low | Error format
**Evidence.** `{success:false, message}` with only an Arabic sentence. There is no machine-readable code, only the first Joi error is returned, `400` is used for semantic errors and `500` for client errors (BUG-12).
**Fix.** RFC 9457 `application/problem+json` (successor of RFC 7807) with a stable `code` and localisable `title`:
```json
{ "type": "https://ibtisama.example/problems/validation", "title": "بيانات غير صالحة", "status": 422,
  "code": "validation_failed", "errors": [{ "field": "startTime", "code": "pattern" }], "requestId": "01J…" }
```
Status code policy: 400 malformed, 401 unauthenticated, 403 forbidden, 404 not found, 409 conflict (slot taken, invalid transition), 422 semantic validation, 429 rate-limited, 500 bug. The web client switches on `code` (F-31 i18n). **Effort: S.**

<a id="api-04"></a>
#### API-04 | Low | Validation coverage
Joi is used in auth, services and dentists, while appointments use manual `if (!x)` checks, and `:id` params, dates, times and query parameters are never validated. **Fix.** `validate({ params, query, body })` middleware on every route with shared schemas (P1-03). **Effort: S.**

<a id="api-05"></a>
#### API-05 | Low | No OpenAPI / documentation
The README documents 6 of 35 endpoints. **Fix.** Generate OpenAPI 3.1 from the shared zod contracts (`@asteasolutions/zod-to-openapi`) and serve `/api/v1/docs` with Swagger UI in non-production. That gives a single source for validation, types and docs. **Effort: M.**

<a id="api-06"></a>
#### API-06 | Low | Health endpoint not usable as readiness probe | `apps/api/src/routes/healthRoutes.js:6-8`
Always returns `200`, even with `db: "disconnected"`. **Fix.** `/health/live` (process up) and `/health/ready` (`503` unless DB and Redis respond within 1 s). **Effort: S.**

<a id="api-07"></a>
#### API-07 | Low | Raw documents as responses
Mongoose documents are returned as-is (`__v`, `updatedAt`, and on `/users/all` also `resetToken`). **Fix.** Explicit DTO mappers per resource (`toAppointmentDTO`). Needed anyway for the MySQL switch, which keeps the JSON shape stable (MYSQL_MIGRATION §4). **Effort: S.**

<a id="api-08"></a>
#### API-08 | Low | No idempotency for booking
A client retry after a timeout or `500` (BUG-04) can't tell "already booked by me" from "taken by someone else". **Fix.** Accept an `Idempotency-Key` header on `POST /appointments` and store `(user_id, key) → appointment_id` for 24 h, returning the original `201` on replay. Cheap once Redis exists. **Effort: S.**

### 9.9 Testing, DevOps & repository hygiene

<a id="ops-01"></a>
#### OPS-01 | High | No automated tests
No test runner, test files or `test` script in any `package.json`. **Fix.** Vitest + Supertest for the API (needs CQ-01's `createApp()` split); a MongoDB replica-set container now and MySQL after Phase 3. Vitest + React Testing Library for components and hooks. Playwright for the booking E2E path. Targets: ≥ 80% line coverage on services and every reproduction in Appendix A as a regression test (P5-01). **Effort: L.**

<a id="ops-02"></a>
#### OPS-02 | High | No CI
There is no `.github/` directory. The `npm-grunt.yml` named in the brief does not exist in any commit. **Fix.** GitHub Actions pipeline: lint, type-check, test (with service containers), `npm audit`, gitleaks, build, and Docker build (full YAML in IMPLEMENTATION_PLAN P5-02). Branch protection on `main` requiring the checks. **Effort: M.**

<a id="ops-03"></a>
#### OPS-03 | High | Production build script fails; runtime requirements wrong | `apps/web/package.json:6-8`; `README.md:7`, `:49`
**Evidence.** ✅ `npm run build -w @ibtisama/web` fails on Node 22.23.2 with `Error: Initiated Worker with invalid NODE_OPTIONS env variable: --use-system-ca is not allowed in NODE_OPTIONS`. Plain `next build` succeeds. The README says "Node.js 18+" and "Next.js 15+", but Next 16 requires Node ≥ 20.9 (`node_modules/next/package.json` engines) and `--use-system-ca` needs ≥ 22.15. No `engines` field or `.nvmrc` exists. Turbopack also warns it inferred the wrong workspace root when another lockfile exists higher up the directory tree.
**Fix.**
- Scripts become plain `next dev|build|start`.
- Developers who need the OS trust store set `NODE_USE_SYSTEM_CA=1` or `NODE_EXTRA_CA_CERTS` locally, never in committed scripts.
- Add `"engines": { "node": ">=22.12 <23 || >=24" }`, `.nvmrc` (`22`), and `turbopack: { root: path.join(__dirname, '../..') }`.
- Correct the README.

**Effort: S.**

<a id="ops-04"></a>
#### OPS-04 | Medium | No containerisation or process lifecycle | `apps/api/src/server.js:40-52`
No Dockerfile or compose file. There is no `SIGTERM` handling (in-flight requests are cut on deploy), no `unhandledRejection` handler, and no graceful MongoDB disconnect. **Fix.** Multi-stage Dockerfiles (non-root, `npm ci --omit=dev`, Next `output: 'standalone'`), `docker-compose.yml` (api, web, mysql/mongo, redis, nginx), and graceful shutdown (P5-03, P5-04). **Effort: M.**

<a id="ops-05"></a>
#### OPS-05 | Medium | No observability
Logging is `console.log` in Arabic with emoji. There are no request IDs, error tracking or metrics. **Fix.** `pino` JSON logs with `X-Request-Id` propagation, Sentry (`@sentry/node`, `@sentry/nextjs`) with PII scrubbing, an uptime check on `/health/ready`, and the MySQL slow-query log (P5-05). **Effort: S–M.**

<a id="ops-06"></a>
#### OPS-06 | Medium | No backups
None configured or documented. **Fix.** MYSQL_MIGRATION §11 (encrypted nightly dumps, binlog PITR, monthly restore test). Interim on MongoDB: `mongodump --oplog` nightly to encrypted off-site storage, with restore tested monthly. **Effort: S–M.**

<a id="ops-07"></a>
#### OPS-07 | Low | Repository hygiene: good, minor gaps
✅ Good:
- `.gitignore` (root and per app) covers `node_modules`, `.env*`, `.next`, build output and logs.
- `.env.example` exists for both apps.
- A lockfile is committed.
- History contains no secrets, build output or databases (§7).

The brief's red flags (venv, `__pycache__`, `flask_session/`, `*.db`) **do not apply**.

Gaps: no `.editorconfig`, Prettier config, `CODEOWNERS` or PR template; `NODE_ENV` and `CLINIC_TZ` missing from `.env.example`; `apps/web/README.md` is boilerplate. **Effort: S.**

<a id="ops-08"></a>
#### OPS-08 | Low | Index management on MongoDB
Mongoose `autoIndex` is on by default, so indexes are built at startup in production and changed index options (BUG-01's partial index) are not applied. **Fix.** `autoIndex: false` in production and an explicit `scripts/sync-indexes.js` run during deploy. Superseded by Knex migrations after Phase 3. **Effort: S.**

## 10. What is already done well

- **Readable, consistent code.** Small files, clear names, one style throughout. An easy codebase to refactor.
- **bcrypt with cost 12** and `select: false` on the password field.
- **CORS** with a single explicit origin and credentials.
- **Joi on auth inputs** rejects unknown keys, so mass assignment of `roles` is blocked (verified).
- **Ownership checks** on appointment read and cancel (verified `403` for another patient).
- **Soft delete** for services and dentists.
- **Polished RTL UI** with loading skeletons, a typed front end (`tsc` clean), React Query, and zod-validated forms.
- **Clean repository**: no secrets, artefacts or databases in history.

---

## Appendix A: reproduction log

Environment: throwaway API (`NODE_ENV=production`, `JWT_SECRET` **unset** unless noted) on `127.0.0.1:5001`, seeded with `npm run seed` data, MongoDB 8.0 single-node replica set on `127.0.0.1:27018`. Run on 2026-12-10, server time 11:53 (UTC+3). No production system was touched. `$PAT`, `$REC` and `$ADM` are tokens from logging in as the seeded patient, receptionist and admin. IDs come from the seeded database.

**A-H0 API headers**
```bash
curl -s -D - -o /dev/null http://127.0.0.1:5001/api/health
# HTTP/1.1 200 OK / X-Powered-By: Express / Access-Control-Allow-Origin: http://localhost:3000   (no security headers)
```
**A-H1 Web headers and SSR** (production build, `next start`)
```bash
curl -sI http://127.0.0.1:3011/ | grep -i powered        # X-Powered-By: Next.js  (no HSTS/CSP/XFO/...)
curl -s http://127.0.0.1:3011/services | grep -c "تنظيف أسنان"   # 0: service names not in HTML
```
**A-S1 Forged admin token (SEC-01)**
```bash
TOKEN=$(node -e 'const c=require("crypto"),b=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const h=b({alg:"HS256",typ:"JWT"}),p=b({userId:"000000000000000000000000",roles:["admin"],iat:Math.floor(Date.now()/1000)});
console.log(h+"."+p+"."+c.createHmac("sha256","dev-secret").update(h+"."+p).digest("base64url"))')
curl -s http://127.0.0.1:5001/api/appointments/users/all -H "Authorization: Bearer $TOKEN"
# HTTP 200 {"success":true,"data":[{"_id":"…","fullName":"مدير النظام","email":"admin@ibtisama.com",…
```
**A-S2 NoSQL injection, enumeration, reset-token exposure (SEC-03, SEC-04)**
```bash
curl -s -X POST :5001/api/password/forgot-password -H 'Content-Type: application/json' -d '{"email":{"$regex":"^admin@"}}'
# 200 "تم إرسال رابط إعادة تعيين كلمة المرور"          ← match
curl -s -X POST :5001/api/password/forgot-password -H 'Content-Type: application/json' -d '{"email":{"$regex":"^nobody-zz"}}'
# 200 "إذا كان البريد مسجلاً، ستصلك رسالة إعادة التعيين"  ← no match
# API log: 📧 … → { '$regex': '^admin@' } http://localhost:3000/reset-password/<adminId>/eppjs9xcdu8mxhbl617
curl -s :5001/api/appointments/users/all -H "Authorization: Bearer $ADM" | grep -o '"resetToken":"[^"]*"'
# "resetToken":"eppjs9xcdu8mxhbl617"
curl -sg ':5001/api/services?category[$ne]=x'   # 8 services returned (vs 2 for category=preventive)
```
**A-S3 Token valid after logout (SEC-06)**: `POST /auth/logout` → 200, then `GET /auth/profile` with the same token → **200**.
**A-S4 No rate limit (SEC-05)**: 25 × wrong password for `admin@ibtisama.com` → 25 × `401`, no `429`.
**A-S5 Timing (SEC-12)**: unknown email 0.0016–0.0030 s; known email 0.259–0.273 s (5 samples each).
**A-S6 Mass-assignment control**: register with `"roles":["admin"]` → `400 "roles" is not allowed` ✔.
**A-S7 Read permission writes (SEC-07)**: receptionist `PATCH /appointments/patients/<adminId>/notes {"adminNotes":"written by receptionist"}` → **200**, stored on the admin account.
**A-S8 IDOR control**: second patient `GET` and `PATCH …/cancel` on the first patient's appointment → `403` / `403` ✔.
**A-S9 DoS via slotMinutes (SEC-09)**: heap-capped instance (`--max-old-space-size=128`):
```bash
curl -X PUT :5003/api/dentists/$DID -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
  -d '{"fullName":"…","specialty":"…","bio":"x","workingDays":[{"day":0,"startTime":"09:00","endTime":"17:00","slotMinutes":0}]}'   # 200
curl --max-time 20 ":5003/api/dentists/$DID/availability?date=2026-12-13&serviceId=$SID"   # no response (HTTP 000)
curl --max-time 3 :5003/api/health                                                          # no response
# log: FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory
```
**A-B1 Cancelled slot unbookable (BUG-01)**: book Sun 2026-12-13 09:00 → 201; cancel → 200; availability `09:00 available: true`; second patient books 09:00 → **409 "هذا الموعد محجوز بالفعل"**.
**A-B2 Race (BUG-02)**: two parallel `POST /appointments` (extraction 10:00, check-up 10:30, same dentist and day) → **201 and 201**; DB: `{10:00–11:00 confirmed}`, `{10:30–11:00 confirmed}`.
**A-B3 Service not offered (BUG-06)**: whitening with the oral surgeon → **201**.
**A-B4 Past slot (BUG-03)**: at 11:53, `date=2026-12-10, startTime=09:00` → **201**.
**A-B5 State machine (BUG-05)**: cancel 14:00–15:00 → other patient books 14:30 → receptionist confirms the cancelled 14:00 → **200**; DB shows both `confirmed`, overlapping. Cancelled 2026-12-14 09:00 → `complete` → **200**.
**A-B6 DOB contract (BUG-09)**: `PUT /auth/profile {"dateOfBirth":"", …}` → **400 "dateOfBirth" must be a valid date**.
**A-B7 Notes overwrite (BUG-07)**: reception writes "STAFF: penicillin allergy" → patient saves profile with "none" → stored value **"none"**.
**A-B8 SMTP from .env ignored + 500 after commit (BUG-08, BUG-04)**: API started from a directory whose `.env` sets `PORT=5002`, `SMTP_HOST=127.0.0.1`, `SMTP_PORT=2525`, `SMTP_USER`, `SMTP_PASS`; local SMTP sink on 2525. Booking → **500**; `countDocuments` for that slot → **1**; retry → **409 "هذا الموعد غير متاح"**; sink log: no connection; API log: `Error: getaddrinfo ENOTFOUND smtp.example.com`.
**A-B9 Cancellation window depends on server TZ (BUG-11)**
```bash
for tz in Asia/Riyadh UTC; do TZ=$tz node -e 'const a=new Date("2026-12-11T10:00:00"),n=new Date("2026-12-10T09:30:00Z");
console.log(process.env.TZ, ((a-n)/36e5).toFixed(1), (a-n)/36e5>=24)'; done
# Asia/Riyadh 21.5 false
# UTC         24.5 true
```
**A-E1 Error handling (BUG-12/13/14, SEC-10)**: `GET /services/not-an-id` → 500 · `GET /appointments/not-an-id` → 500 · malformed JSON → 500 · 150 KB body → 500 · `?q=(` → 500 · `?limit=0` → all rows, `pages: null` · duplicate slug → 409 "هذا الموعد محجوز بالفعل". (`?page=abc` → 200; *not* a bug.)
**A-E2 CORS/CSRF**: preflight from `Origin: https://evil.example` → `Access-Control-Allow-Origin: http://localhost:3000` (browser blocks ✔); `POST /auth/logout` with `Content-Type: text/plain` → 200 (SEC-16).
**A-P1 Unpaginated lists**: `/appointments`, `/appointments/patients`, `/appointments/users/all`, `/appointments/my` return every row; `page`/`limit` ignored.
**A-M1 MongoDB plans**: `appointments.find({patient}).sort({date:-1,startTime:-1})` → `SORT` over `COLLSCAN`; `find({date,status:{$nin:['cancelled']}})` → `COLLSCAN`; indexes: `_id`, `{dentist,date,startTime}`.

## Appendix B: verification environment

| Component | Version |
|---|---|
| OS | Linux 7.0 (Ubuntu 24.04 userland), TZ Asia/Damascus (UTC+3) |
| Node / npm | 22.23.2 / 10.9.8 |
| MongoDB | 8.0.32, single-node replica set (throwaway, scratch directory) |
| MySQL | 8.0.46 (throwaway instance on port 3307, scratch directory; `sql_mode` STRICT, `time_zone` +00:00, utf8mb4_0900_ai_ci) |
| Dependencies | `npm ci` from the committed lockfile (521 packages) |

All test data was synthetic. The repository was not modified except for adding the four documents in `docs/`.
