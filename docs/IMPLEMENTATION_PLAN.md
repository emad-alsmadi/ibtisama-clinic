# Implementation Plan: Ibtisama Dental Clinic

> Implements the findings in [AUDIT_REPORT.md](AUDIT_REPORT.md) (IDs like **SEC-01**, **BUG-02**), the migration in [MYSQL_MIGRATION.md](MYSQL_MIGRATION.md) and the features in [FEATURE_GAP_ANALYSIS.md](FEATURE_GAP_ANALYSIS.md) (IDs like **F-07**).
> **Status: proposal awaiting approval. No code has been changed.**

## Table of contents

1. [Ground rules](#1-ground-rules)
2. [Roadmap at a glance](#2-roadmap-at-a-glance)
3. [Breaking changes register](#3-breaking-changes-register)
4. [New dependencies and why](#4-new-dependencies-and-why)
5. [Phase 0: Emergency](#5-phase-0-emergency)
6. [Phase 1: Security hardening](#6-phase-1-security-hardening)
7. [Phase 2: Architecture refactor](#7-phase-2-architecture-refactor)
8. [Phase 3: MySQL migration](#8-phase-3-mysql-migration)
9. [Phase 4: Performance & API](#9-phase-4-performance--api)
10. [Phase 5: Testing, CI/CD, Docker, observability](#10-phase-5-testing-cicd-docker-observability)
11. [Phase 6: Missing features](#11-phase-6-missing-features)
12. [Finding → task traceability](#12-finding--task-traceability)

---

## 1. Ground rules

- **Every phase ends green.** The app builds, all tests pass, and the booking flow works end to end. No phase leaves a half-migrated layer behind a flag that is on.
- **Small PRs.** One task is one PR of 1–5 commits using Conventional Commits (`fix(api): …`, `feat(web): …`), reviewed and merged before the next dependent task starts.
- **Tests come with fixes.** Each finding's reproduction in AUDIT_REPORT Appendix A becomes a regression test in the PR that fixes it. That is why test scaffolding (P0-01) and minimal CI (P0-02) come **before** Phase 5. Phase 5 completes coverage, E2E and security scanning, but must not be the first time tests exist.
- **API contract.** Existing request and response shapes are preserved unless the change is the fix. Every break is listed in §3 and ships in the same PR as the front-end change.
- **No destructive operations** (data deletion, history rewrite, force push, dropping indexes or collections in production) without explicit sign-off in the PR. Index changes on production run from scripts, never from app start-up.
- **Effort scale.** S ≤ 1 day, M ≤ 1 week, L > 1 week, for one developer familiar with the codebase.

## 2. Roadmap at a glance

| Phase | Goal | Effort | Exit criteria |
|---|---|---|---|
| **0 Emergency** | Close actively exploitable holes and data-corrupting bugs | ~8–10 dev-days | All Critical/High SEC and BUG findings except SEC-02/05/06 fixed with regression tests; CI runs lint + tests |
| **1 Security hardening** | Rate limits, sessions, validation, headers, logging | ~10–12 dev-days | Remaining High SEC findings closed; Observatory A+ on web; every route validated |
| **2 Architecture refactor** | Layered, testable API; shared contracts; `/api/v1` | ~15 dev-days | Controllers ≤ 30 lines each; services unit-tested with fakes; web on typed client |
| **3 MySQL migration** | Swap persistence with no API change | ~12–15 dev-days | Same test suite green on MySQL; data migrated with verified checksums; Mongo read-only then retired |
| **4 Performance & API** | Bundle, SSR, caching, jobs, docs | ~10 dev-days | Home first-load JS ≤ 300 KB gz; OpenAPI published; emails via queue |
| **5 Testing, CI/CD, Docker, observability** | Production-grade delivery | ~10 dev-days | ≥ 80% service coverage; E2E booking test; images built in CI; alerts wired; restore drill passed |
| **6 Missing features** | Operate the clinic fully from the product | 6–10 weeks, prioritised | Per FEATURE_GAP_ANALYSIS §12 |

Phases 0–5 take ≈ 3–4 months for one developer, or ≈ 2 months for two working in parallel. Phases 4 and 5 parallelise well with Phase 3.

```
P0 ──► P1 ──► P2 ──► P3 ──► P4
 │                    ╲
 └─(P0-01/02 tests+CI)─► P5 (continuous; finalised after P3)
                         P6a/b/c after P2 (features built on the new layers)
```

## 3. Breaking changes register

| Task | Change | Who is affected | Mitigation |
|---|---|---|---|
| P0-03 | Reset link becomes `/reset-password?token=…`; old `/:userId/:token` links stop working | Users with an unused reset email | Links are short-lived; old route shows "link expired, request a new one" |
| P0-08 | Staff notes move from `medicalNotes` to `staffNotes`; patients no longer see or edit them | Admin patient list, patient profile | Same PR updates both pages; existing values copied to `staffNotes` and flagged for review |
| P1-04 | Error body becomes `application/problem+json` with `code`; `message` kept | Web axios interceptor | Interceptor reads `title ?? message`; old `message` kept for one release |
| P1-06 | Login/register no longer return `data.token`; auth is cookie-only; web calls the API via `/api` (Next rewrite) | Web app; any external API consumer (none known) | Same PR updates `AuthProvider` and `lib/api.ts`; all users log in once after deploy |
| P2-05 | Routes move to `/api/v1/...` with new resource paths (AUDIT API-01) | Web app | Old paths stay as aliases with `Deprecation`/`Sunset` headers for one release |
| P3-05 | Persistence changes to MySQL | None at API level: IDs stay 24-hex strings (`public_id`) | Contract tests run on both back ends (P3-02) |

## 4. New dependencies and why

Only what a finding requires. Each is added in the task named.

| Package | Task | Why this one |
|---|---|---|
| `vitest`, `supertest`, `mongodb-memory-server` (dev) | P0-01 | Fast ESM-native runner shared with the web app. In-memory **replica set** gives transactions with no Docker on dev machines |
| `helmet` | P1-05 | Maintained, minimal, sets every header in AUDIT §9.4 |
| `express-rate-limit`, `rate-limit-redis`, `ioredis` | P1-01 | Shared counters across instances and restarts; Redis is reused for jobs (P4-06) |
| `pino`, `pino-http` | P1-07 | Structured JSON logs with built-in redaction and low overhead |
| `zod` (API) | P2-03 | Already used by the web app. One schema language lets API and web share contracts and generate OpenAPI (P4-05). Replaces Joi over Phase 2 |
| `knex`, `mysql2` | P3-01 | Plain-JS friendly, first-class migrations, `.forUpdate()` for the booking lock, no code generation step. Prisma or Drizzle are reasonable if the API moves to TypeScript, but would add a build step today |
| `bullmq` | P4-06 | Retries and backoff for notifications on the Redis we already run |
| `@asteasolutions/zod-to-openapi`, `swagger-ui-express` (non-prod) | P4-05 | OpenAPI generated from the same zod contracts |
| `@sentry/node`, `@sentry/nextjs` | P5-05 | Error tracking with PII scrubbing; free tier fits a clinic |
| `@playwright/test`, `@testing-library/react`, `jsdom` (dev) | P5-01 | E2E booking flow; component tests |
| `@radix-ui/react-dialog` | F-32 (P6a) | Accessible modal by construction |

Explicitly **not** added: an ORM/ODM swap during Phase 2, a DI framework (plain factory functions suffice), GraphQL, a CMS, Kubernetes manifests, or a CAPTCHA (only if abuse appears after rate limits).

---

## 5. Phase 0: Emergency

**Goal:** stop the bleeding without restructuring. Fixes go into the existing files.

| ID | Task | Files | Depends | Effort | Fixes |
|---|---|---|---|---|---|
| P0-01 | Test harness: split `app.js` (build app) from `server.js` (listen); Vitest + Supertest + in-memory replica set; regression test per Appendix A item | `apps/api/src/app.js` (new), `server.js`, `apps/api/test/**`, `apps/api/package.json`, `vitest.config.js` | – | S | prerequisite |
| P0-02 | Minimal CI: lint (web), `tsc`, API tests, web build | `.github/workflows/ci.yml` | P0-01 | S | OPS-02 (partial) |
| P0-03 | Config module, fail fast; `import 'dotenv/config'` first; lazy SMTP transport; JWT `HS256` pinned + `iss`/`aud`; secure reset tokens (crypto, hashed, single use, 30 min, never logged); `getUsers` DTO | `config/env.js` (new), `server.js`, `utils/jwt.js`, `utils/email.js`, `models/User.js`, `controllers/authController.js`, `routes/passwordRoutes.js`, `apps/web/src/app/reset-password/**`, `hooks/auth/useAuth.ts` | P0-01 | S | SEC-01, BUG-08, SEC-04 |
| P0-04 | NoSQL injection: `mongoose.set('sanitizeFilter', true)`, `runValidators`, `app.set('query parser','simple')`, Joi on forgot-password, single neutral `202` response | `config/db.js`, `server.js`/`app.js`, `authController.js` | P0-01 | S | SEC-03, DB-04, SEC-12 (partial) |
| P0-05 | Seed guard (`seed:demo` refuses outside dev DBs) + `create-admin` CLI; rotate demo passwords wherever the seed was ever run on shared DBs | `seed.js` → `scripts/seed-demo.js`, `scripts/create-admin.js`, `package.json`, `README.md` | – | S | SEC-15 |
| P0-06 | Working-hours validation (HH:MM, end > start, `slotMinutes ∈ {10,15,20,30,45,60}`) in Joi **and** Mongoose; `generateSlots` guard + iteration cap | `controllers/dentistController.js`, `models/Dentist.js`, `utils/slots.js` | P0-01 | S | SEC-09 |
| P0-07 | Booking integrity on MongoDB: partial unique index (script); transaction with dentist write-lock and overlap check; state-machine transitions; dentist-offers-service; clinic-TZ "now" + no past slots; same checks for admin booking | `models/Appointment.js`, `controllers/appointmentController.js`, `utils/slots.js`, `scripts/migrate-indexes-2026-12.js` (new), `apps/web/src/lib/utils.ts` | P0-01 | M | BUG-01, 02, 03, 05, 06, 11, 15 |
| P0-08 | Notes split: `staffNotes` field; `PATCH /patients/:id/notes` requires new `patients:notes:write` and a patient target; patients never see `staffNotes` | `models/User.js`, `config/permissions.js`, `routes/appointmentRoutes.js`, `appointmentController.js`, `authController.js`, `apps/web/src/app/admin/patients/page.tsx` | P0-01 | S | BUG-07, SEC-07 |
| P0-09 | Notifications never fail a committed operation (`.catch` + log); fix the "week" KPI | `appointmentController.js`, `authController.js` | P0-03 | S | BUG-04, BUG-10 |
| P0-10 | Front-end quick fixes: safe `redirect`; empty DOB sends `undefined`; clear invalid pre-selected dentist; invalidate `slots` on cancel | `app/login/page.tsx`, `lib/validation.ts`, `app/profile/page.tsx`, `app/book/page.tsx`, `hooks/appointments/useAppointments.ts` | – | S | SEC-11, BUG-09, BUG-06 (UI), BUG-17 |
| P0-11 | Build & runtime: drop `--use-system-ca` from scripts; `engines`, `.nvmrc`; `turbopack.root`; README Node ≥ 22 / Next 16 | `apps/web/package.json`, `package.json`, `.nvmrc`, `apps/web/next.config.ts`, `README.md` | – | S | OPS-03 |

### Acceptance criteria & verification

- **P0-01:** `npm test -w @ibtisama/api` runs with no external services. `app.js` exports `createApp()` and importing it opens no sockets. At least one passing test per Appendix A item, each **failing on `main`** and passing after its fix.
- **P0-02:** Opening a PR runs the workflow, and a deliberate lint error fails it.
- **P0-03:** Starting without `JWT_SECRET`, or with one shorter than 32 characters, exits with a clear message. A test signs a token with `dev-secret` and expects `401`. Mail sent through an SMTP sink configured via `.env` arrives. The reset token is 43 base64url characters; the DB stores only its SHA-256; reuse returns `400`; the logs contain no token (assert on the captured pino output); `/users` output has no `resetToken*` keys.
- **P0-04:** `{"email":{"$regex":"^a"}}` gives `400`. Known and unknown emails get an identical `202` body. `?category[$ne]=x` applies no operator: the simple query parser keeps it as an unknown key, so the list is unfiltered. A `$` object that reaches a model filter is wrapped in `$eq` and fails to cast instead of running. Mongoose 8.24 does not sanitize `countDocuments()`, so the query parser and Joi stay the first line of defence.
- **P0-05:** `NODE_ENV=production npm run seed:demo` exits non-zero without touching data. `create-admin` rejects passwords under 12 characters.
- **P0-06:** `slotMinutes: 0` gives `400`. A unit test calls `generateSlots` with step 0 and gets an exception within 10 ms, not a hang.
- **P0-07:**
  - Re-booking a cancelled slot gives `201`.
  - 20 parallel overlapping booking requests yield exactly 1 `201` and 19 `409` (test uses `Promise.all`).
  - Confirming a cancelled appointment gives `409 invalid_transition`.
  - A whitening booking with the surgeon gives `422`.
  - A slot earlier today gives `422`.
  - Cancellation-window tests pass under both `TZ=UTC` and `TZ=Asia/Riyadh` (CI runs the suite under `TZ=UTC`).
- **P0-08:** A receptionist writing notes on an admin gets `422`/`404`. A patient profile save leaves `staffNotes` unchanged. A patient's `GET /auth/profile` has no `staffNotes`.
- **P0-09:** With the SMTP sink stopped, booking returns `201` and an error is logged.
- **P0-10:** `/login?redirect=https://evil.example` lands on `/` after login (Playwright later in P5-01; manual check now). A profile save without DOB succeeds.
- **P0-11:** `npm run build` succeeds on Node 22 and 24 in CI.

### Key code (P0-07): MongoDB booking with a transaction

```js
// apps/api/src/controllers/appointmentController.js (Phase 0 shape; moves into BookingService in P2-02)
import mongoose from 'mongoose';
import { assertTransition } from '../domain/appointmentStatus.js';
import { clinicNow, clinicLocalToUtc } from '../utils/clinicTime.js';

const MIN_LEAD_MINUTES = 60;

export const createAppointment = asyncHandler(async (req, res) => {
  const { value, error } = bookingSchema.validate(req.body); // HH:MM, YYYY-MM-DD, 24-hex ids
  if (error) throw new ApiError(400, error.details[0].message);
  const { dentistId, serviceId, date, startTime, notes } = value;

  if (clinicLocalToUtc(date, startTime) < new Date(clinicNow().getTime() + MIN_LEAD_MINUTES * 60_000)) {
    throw new ApiError(422, 'لا يمكن الحجز في وقت ماضٍ');
  }

  const appointment = await mongoose.connection.transaction(async (session) => {
    // Writing to the dentist document makes concurrent bookings for this dentist conflict;
    // MongoDB aborts one with a TransientTransactionError and `transaction()` retries it.
    const dentist = await Dentist.findOneAndUpdate(
      { _id: dentistId, isActive: true }, { $inc: { bookingSeq: 1 } }, { new: true, session },
    );
    if (!dentist) throw new ApiError(404, 'الطبيب غير موجود');
    const service = await Service.findOne({ _id: serviceId, isActive: true }).session(session);
    if (!service) throw new ApiError(404, 'الخدمة غير موجودة');
    if (!dentist.services.some((s) => s.equals(service._id))) throw new ApiError(422, 'الطبيب لا يقدم هذه الخدمة');

    const endTime = addMinutes(startTime, service.durationMinutes);
    if (!fitsWorkingDay(dentist, date, startTime, endTime)) throw new ApiError(409, 'هذا الموعد غير متاح');
    const clash = await Appointment.exists({
      dentist: dentist._id, date, status: { $ne: 'cancelled' },
      startTime: { $lt: endTime }, endTime: { $gt: startTime },
    }).session(session);
    const blocked = await BlockedSlot.exists({
      dentist: dentist._id, date, startTime: { $lt: endTime }, endTime: { $gt: startTime },
    }).session(session);
    if (clash || blocked) throw new ApiError(409, 'هذا الموعد غير متاح');

    const status = env.AUTO_CONFIRM ? 'confirmed' : 'pending';
    const [created] = await Appointment.create([{
      patient: req.user.sub, dentist: dentist._id, service: service._id, date, startTime, endTime,
      status, notes, confirmedAt: status === 'confirmed' ? new Date() : undefined,
    }], { session });
    return created;
  });

  notifyBookingCreated(appointment).catch((err) => req.log.error({ err }, 'booking email failed')); // BUG-04
  res.status(201).json({ success: true, message: 'تم حجز الموعد بنجاح', data: await toAppointmentDTO(appointment) });
});
```

```js
// scripts/migrate-indexes-2026-12.js: run once per environment during deploy (never from app start)
await db.collection('appointments').dropIndex('dentist_1_date_1_startTime_1');
await db.collection('appointments').createIndex(
  { dentist: 1, date: 1, startTime: 1 },
  { unique: true, name: 'uniq_active_slot', partialFilterExpression: { status: { $in: ['pending', 'confirmed', 'completed', 'no_show'] } } },
);
await db.collection('appointments').createIndex({ patient: 1, date: -1, startTime: -1 }, { name: 'patient_history' });
await db.collection('appointments').createIndex({ date: 1, startTime: 1 }, { name: 'by_date' });
await db.collection('blockedslots').createIndex({ dentist: 1, date: 1 }, { name: 'dentist_day' });
```
> Requires a replica set: Atlas always is; for local development use `mongod --replSet rs0` or the compose file in P5-03. Before creating the partial unique index, run `scripts/find-duplicate-active-slots.js` (aggregate on `{dentist,date,startTime}` with `status != cancelled`, `count > 1`). Duplicates cannot exist today, because the old index was stricter, so this is a safety net.

---

## 6. Phase 1: Security hardening

| ID | Task | Files | Depends | Effort | Fixes |
|---|---|---|---|---|---|
| P1-01 | Rate limiting (Redis-backed) per AUDIT §9.3; `trust proxy`; `express.json({limit:'20kb'})`; per-account lockout | `middlewares/rateLimit.js` (new), `infra/redis.js` (new), routes | P0-01 | S | SEC-05 |
| P1-02 | Password policy (10–72 bytes) shared by API and web; dummy bcrypt on unknown email; neutral messages | `authController.js`, `apps/web/src/lib/validation.ts` | P0-04 | S | SEC-12, SEC-13 |
| P1-03 | `validate({params,query,body})` middleware on **every** route: ObjectId, YYYY-MM-DD, HH:MM, pagination bounds, enum allowlists; escaped regex search | `middlewares/validate.js` (new), all routes/controllers | P0-01 | M | API-04, SEC-10, BUG-13, BUG-09 (API) |
| P1-04 | Central error handler: problem+json, `code`, CastError/JSON/413 mapping, duplicate-key mapping, request ID in body; web interceptor reads `code` | `middlewares/errorHandler.js`, `apps/web/src/lib/api.ts` | P1-03 | S | BUG-12, BUG-14, API-03 |
| P1-05 | Security headers: helmet (API); `headers()` + nonce CSP in `proxy.ts` (web); `poweredByHeader:false` | `app.js`, `apps/web/next.config.ts`, `apps/web/src/proxy.ts` | – | S | SEC-08 |
| P1-06 | Sessions: cookie-only (no token in body or `localStorage`); Next rewrite `/api/*`; 15-min access + rotating refresh (`refresh_tokens`); `tokenVersion`; roles loaded per request (60 s cache); logout revokes; JSON-only mutations + Origin check | `authController.js`, `middlewares/auth.js`, `models/RefreshToken.js` (new), `models/User.js`, `apps/web/next.config.ts`, `providers/AuthProvider.tsx`, `lib/api.ts`, `hooks/auth/useAuth.ts` | P1-04 | M | SEC-02, SEC-06, SEC-16 |
| P1-07 | Logging: pino + pino-http, `X-Request-Id`, redaction; security events (login ok/fail, lockout, reset, role change, notes access) to `audit_logs` | `infra/logger.js` (new), `middlewares/requestId.js` (new), `models/AuditLog.js` (new), auth/appointment controllers | P0-01 | M | SEC-19, OPS-05 (partial) |
| P1-08 | Email hygiene: `escapeHtml` on every interpolation; `requireTLS` / `minVersion: TLSv1.2` | `utils/email.js` | P0-03 | S | SEC-17, SEC-18 |
| P1-09 | Data minimisation: appointment responses no longer populate `medicalNotes`; explicit DTOs for user, patient and appointment | `appointmentController.js`, `dto/*.js` (new) | P0-08 | S | SEC-14 (partial), API-07 |

### Acceptance criteria & verification

- **P1-01:**
  - The 6th login within a minute from one IP gets `429` with `Retry-After`.
  - The 6th for one email from rotating IPs gets `429`.
  - Counters survive an API restart (Redis).
  - The integration test uses a real Redis via compose, or `ioredis-mock` in unit tests.
- **P1-02:** The login timing difference between unknown and known emails is under 50 ms (p50 of 20 samples, as an integration test).
- **P1-03:** A table-driven test sends malformed `:id`, date, time, `limit=0` and `q=(` to every route, and expects `400`/`422` and never `500`.
- **P1-04:** Malformed JSON gives `400 invalid_json`. A 150 KB body gives `413`. A duplicate slug gives `409 slug_taken`. Every error body has `requestId`.
- **P1-05:** The `curl -I` checks in AUDIT §9.4 pass. Mozilla Observatory gives A+ (web). There are no CSP violations in a Playwright run through the full booking flow (listen for `securitypolicyviolation`).
- **P1-06:**
  - `localStorage` is empty after login.
  - A token is rejected after logout.
  - After a password reset, all sessions get `401`.
  - Removing the receptionist role takes effect within 60 s.
  - Reusing a rotated refresh token revokes the family.
  - `POST` with `text/plain` gives `415`.
- **P1-07:** Log lines are JSON with `reqId`. Grepping the logs for `password|token|authorization` finds nothing. Five failed logins produce five `auth.login_failed` audit rows.
- **P1-09:** `GET /appointments/:id` has no `medicalNotes`. A snapshot test pins every DTO's keys.

---

## 7. Phase 2: Architecture refactor

**Goal:** SOLID layering so Phase 3 swaps one layer, and features (Phase 6) land in services, not controllers.

| ID | Task | Files | Depends | Effort | Fixes |
|---|---|---|---|---|---|
| P2-01 | Layered structure and composition root `createApp({ env, repos, services, logger, clock })`; thin controllers; repository interfaces with a Mongo implementation | `apps/api/src/**` (layout below) | P1-* | L | CQ-01 |
| P2-02 | `AvailabilityService` (pure, clock-injected) + `BookingService` (transactions, policy, state machine, notifier port); delete the duplicate slot code | `services/availability.js`, `services/booking.js`, `domain/*`, `repositories/mongo/*` | P2-01 | M | CQ-02, PERF-06, BUG-15 |
| P2-03 | `packages/contracts` workspace: zod schemas, enums, DTO types, used by API validation and web forms and types; Joi removed | `packages/contracts/**`, `apps/api/src/http/middlewares/validate.js`, `apps/web/src/lib/validation.ts` | P2-01 | M | CQ-02, CQ-07, API-04 |
| P2-04 | Hygiene: `domain/constants.js`; remove dead code; API ESLint + Prettier for both apps; fix the 5 web ESLint errors | repo-wide | – | S | CQ-03, CQ-04, CQ-05, CQ-06 |
| P2-05 | `/api/v1` resource routes (AUDIT API-01), uniform pagination `{data, meta}`, old routes as deprecated aliases | `http/routes/v1/*`, `http/routes/legacy.js` | P2-01 | M | API-01, API-02 |
| P2-06 | Typed web API client (`api.appointments.list()` …) on the contracts; React Query hooks use it; no `as` casts | `apps/web/src/lib/api/**`, `hooks/**` | P2-03, P2-05 | M | CQ-07 |

### Target layout (API)

```
apps/api/src/
├─ server.js                 # load env → build deps → createApp → listen → graceful shutdown
├─ app.js                    # createApp(deps): middleware, routes, error handler (no I/O)
├─ config/env.js             # validated, frozen env
├─ domain/                   # pure, no I/O
│  ├─ appointmentStatus.js   # TRANSITIONS, assertTransition()
│  ├─ clinicTime.js          # clinicNow(), clinicLocalToUtc(), utcToClinic()
│  ├─ availability.js        # generateSlots(workingHours, duration, busy[], now, policy)
│  ├─ errors.js              # NotFound, Conflict, Unprocessable, Forbidden → mapped to problem+json
│  └─ permissions.js
├─ services/                 # use cases; depend on repository interfaces + ports
│  ├─ authService.js  bookingService.js  availabilityService.js  catalogService.js  patientService.js
├─ repositories/
│  ├─ interfaces.md          # method contracts shared by implementations
│  ├─ mongo/                 # Phase 2
│  └─ mysql/                 # Phase 3 (same methods)
├─ http/
│  ├─ routes/v1/*.js  routes/legacy.js
│  ├─ controllers/*.js       # parse → service → DTO, ≤ 30 lines each
│  ├─ middlewares/{auth,validate,rateLimit,errorHandler,requestId}.js
│  └─ dto/*.js
├─ infra/{logger,redis,mailer,queue}.js
└─ jobs/notifications.js
```

### Key code (P2-02): `BookingService` with injected dependencies

```js
// apps/api/src/services/bookingService.js
import { Conflict, NotFound, Unprocessable } from '../domain/errors.js';
import { assertBookable } from '../domain/bookingPolicy.js';

/**
 * @param {{
 *   tx: <T>(fn: (t: unknown) => Promise<T>) => Promise<T>,
 *   dentists: { lockForBooking(id, t): Promise<Dentist|null> },
 *   services: { findActive(id, t): Promise<Service|null> },
 *   appointments: { hasOverlap(q, t): Promise<boolean>, create(a, t): Promise<Appointment> },
 *   blocked: { hasOverlap(q, t): Promise<boolean> },
 *   clock: { now(): Date, clinicToUtc(date, time): Date },
 *   policy: { minLeadMinutes: number, maxHorizonDays: number, autoConfirm: boolean },
 *   notifier: { bookingCreated(a): Promise<void> },
 * }} deps
 */
export function createBookingService(deps) {
  const { tx, dentists, services, appointments, blocked, clock, policy, notifier } = deps;

  async function book({ actor, patientId, dentistId, serviceId, date, startTime, notes }) {
    const patient = actor.can('appointments:manage') ? patientId : actor.id;
    const startsAt = clock.clinicToUtc(date, startTime);
    assertBookable({ startsAt, now: clock.now(), policy, actor });

    const created = await tx(async (t) => {
      const dentist = await dentists.lockForBooking(dentistId, t);     // Mongo: write-conflict · MySQL: SELECT … FOR UPDATE, tx at READ COMMITTED (MYSQL_MIGRATION §6.3)
      if (!dentist?.isActive) throw new NotFound('dentist');
      const service = await services.findActive(serviceId, t);
      if (!service) throw new NotFound('service');
      if (!dentist.serviceIds.includes(service.id)) throw new Unprocessable('dentist_does_not_offer_service');

      const endsAt = new Date(startsAt.getTime() + service.durationMinutes * 60_000);
      if (!dentist.worksDuring(startsAt, endsAt)) throw new Conflict('slot_unavailable');
      const q = { dentistId: dentist.id, startsAt, endsAt };
      if ((await appointments.hasOverlap(q, t)) || (await blocked.hasOverlap(q, t))) throw new Conflict('slot_unavailable');

      return appointments.create({
        patientId: patient, dentistId: dentist.id, serviceId: service.id, startsAt, endsAt, notes,
        status: policy.autoConfirm ? 'confirmed' : 'pending',
      }, t);
    });

    await notifier.bookingCreated(created); // enqueue only (P4-06); never throws to the caller
    return created;
  }

  return { book };
}
```
Unit tests construct it with in-memory fakes (`tx = (fn) => fn(null)`) and a fixed `clock`, so no database is needed. Integration tests construct it with the Mongo repositories (Phase 2) and the MySQL repositories (Phase 3). This is the open-closed and dependency-inversion payoff: Phase 3 changes `repositories/`, and nothing above it.

### Acceptance criteria & verification

- **P2-01:** No file under `http/controllers` imports from `models/` or `mongoose` (ESLint `no-restricted-imports`). All Phase 0/1 tests still pass unchanged.
- **P2-02:** `BookingService` and `AvailabilityService` have ≥ 90% line coverage using fakes. `utils/slots.js` and the duplicate in `dentistController.js` are deleted.
- **P2-03:** Changing a field's max length in `packages/contracts` changes both the web form error and the API `422` (one test per side).
- **P2-04:** `npm run lint` passes with 0 errors and 0 warnings in both apps. Prettier check passes in CI.
- **P2-05:** Each old route returns the same body as before plus `Deprecation: true` (contract test). List endpoints reject `limit > 100`.
- **P2-06:** `grep -R " as (User|Dentist|Service)" apps/web/src` returns nothing. `tsc` passes.

---

## 8. Phase 3: MySQL migration

Full technical detail, code and runbook: **[MYSQL_MIGRATION.md](MYSQL_MIGRATION.md)**. Read §1 there first; it contains the go/no-go reasoning.

| ID | Task | Files | Depends | Effort | Acceptance |
|---|---|---|---|---|---|
| P3-01 | Knex + `mysql2`; `knexfile.js`; baseline migration; `ibtisama_app` and `ibtisama_migrator` users; MySQL 8.4 + Redis in compose | `apps/api/knexfile.js`, `apps/api/migrations/**`, `docker-compose.yml`, `.env.example` | P2-01 | S | `npx knex migrate:latest` then `migrate:rollback` then `latest` is clean; `SHOW CREATE TABLE` matches MYSQL_MIGRATION §5 |
| P3-02 | MySQL repositories implementing the Phase 2 interfaces; the **same** repository contract test suite runs against Mongo and MySQL | `repositories/mysql/*.js`, `test/repositories/*.contract.test.js` | P3-01, P2-02 | L | Contract suite green on both; booking race test: 20 parallel → 1 created, **including a variant with a plain read before the lock** (the booking transaction must run at READ COMMITTED, MYSQL_MIGRATION §6.3) |
| P3-03 | `DB_DRIVER=mongo|mysql` switch in the composition root (default `mongo`); CI matrix runs the full API suite on both | `server.js`, `.github/workflows/ci.yml` | P3-02 | S | Both matrix legs green |
| P3-04 | Data migration script + pre-flight report; dry runs on an anonymised production snapshot until 0 blocking issues | `apps/api/scripts/migrate-mongo-to-mysql.js` | P3-01 | M | Dry run: 0 blocking issues, counts and checksums match, rolled back |
| P3-05 | Cut-over per runbook (maintenance window ≤ 30 min); flip `DB_DRIVER=mysql`; smoke tests; Mongo kept read-only 30 days | runbook | P3-03, P3-04 | S | Smoke checklist passes; error rate and p95 latency at or below baseline for 24 h |
| P3-06 | Decommission: remove Mongoose models and Mongo repos; drop the `DB_DRIVER` switch; archive the final `mongodump` (encrypted) | `apps/api/src/models/**`, `repositories/mongo/**`, `package.json` | P3-05 + 30 days | S | Mongoose not in `npm ls`; CI single-leg |

---

## 9. Phase 4: Performance & API

| ID | Task | Files | Depends | Effort | Fixes |
|---|---|---|---|---|---|
| P4-01 | Static icon map + `<ServiceIcon>` component; `icon` allowlist in contracts. **Quick win: may ship any time** | `apps/web/src/lib/icons.ts`, `components/cards/ServiceCard.tsx`, `app/services/[id]/page.tsx` | – | S | PERF-01, CQ-06 (part) |
| P4-02 | Public pages as Server Components (`/`, `/services`, `/services/[slug]`, `/dentists`, `/dentists/[id]`) with `revalidate: 300` and `generateMetadata`; remove `images.unoptimized` | `apps/web/src/app/**` | P2-06 | M | PERF-02 |
| P4-03 | HTTP caching for catalogue GETs (`Cache-Control: public, max-age=60, stale-while-revalidate=300`, `ETag`); `no-store` everywhere else | `http/routes/v1/catalog.js` | P2-05 | S | – |
| P4-04 | Search debounce (300 ms); lean queries and projections; no unbounded lists | `app/services/page.tsx`, repositories | P2-05 | S | PERF-04, PERF-05 |
| P4-05 | OpenAPI 3.1 from contracts; `/api/v1/docs` (non-prod); README links to it | `packages/contracts/openapi.js`, `http/docs.js` | P2-03 | M | API-05 |
| P4-06 | BullMQ `notifications` queue (5 retries, exponential backoff, dead-letter); booking/cancel/reset enqueue after commit; worker process | `infra/queue.js`, `jobs/notifications.js`, `worker.js`, compose | P1-01 | S | BUG-04 (final), F-19 |
| P4-07 | `Idempotency-Key` on `POST /appointments` (Redis, 24 h) | `http/middlewares/idempotency.js` | P1-01 | S | API-08 |
| P4-08 | Field-level encryption for clinical fields (AES-256-GCM, key ID per value, key from secret manager); migration encrypts existing rows | `infra/crypto.js`, `repositories/mysql/patients.js`, `migrations/*_encrypt_clinical.js` | P3-05 | M | SEC-14 |
| P4-09 | `MotionConfig reducedMotion="user"`; `LazyMotion` + `m` | `app/layout.tsx`, components | – | S | PERF-07 |

**Why P4-08 waits for Phase 3:** encrypting in Mongo first would mean migrating ciphertext and re-validating it twice. Until then, P1-09 (minimisation) and P0-08 (notes split) reduce exposure.

```js
// apps/api/src/infra/crypto.js (P4-08): field-level encryption
import crypto from 'node:crypto';
const KEYS = loadKeys(); // { [keyId]: Buffer(32) } from the secret manager; env.FIELD_KEY_CURRENT = 'k2026a'
export function encryptField(plain) {
  if (plain == null) return null;
  const keyId = env.FIELD_KEY_CURRENT;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEYS[keyId], iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `v1.${keyId}.${iv.toString('base64url')}.${ct.toString('base64url')}.${c.getAuthTag().toString('base64url')}`;
}
export function decryptField(token) {
  if (token == null) return null;
  const [v, keyId, iv, ct, tag] = token.split('.');
  if (v !== 'v1') throw new Error('unknown ciphertext version');
  const d = crypto.createDecipheriv('aes-256-gcm', KEYS[keyId], Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}
```

### Acceptance criteria & verification

- **P4-01:** Measured on the production build:
  - `/` first-load JS ≤ 300 KB gz; baseline 448 KB, scratch-build result 291 KB (AUDIT PERF-01).
  - No chunk contains `ArrowBigDownDash` (a canary icon that must not be bundled).
- **P4-02:** `curl -s /services | grep -c '<service name>'` is ≥ 1. Lighthouse mobile LCP < 2.5 s on throttled 4G for `/` and `/services`.
- **P4-03:** A repeat `GET /api/v1/services` with `If-None-Match` returns `304`.
- **P4-05:** `npx @redocly/cli lint openapi.json` passes. Every route in the inventory appears.
- **P4-06:** With the SMTP sink down, booking returns `201`; the job retries 5× and lands in the dead-letter queue; an alert fires (P5-05).
- **P4-07:** Two identical `POST`s with the same key return the same appointment id, and only one row exists.
- **P4-08:** No plaintext clinical value appears in `mysqldump` output (grep for a seeded sentinel string). Decrypt round-trip and key rotation tests pass.

---

## 10. Phase 5: Testing, CI/CD, Docker, observability

| ID | Task | Files | Depends | Effort | Fixes |
|---|---|---|---|---|---|
| P5-01 | Coverage to targets; web unit tests (Vitest + RTL); Playwright E2E (register → book → see in "my appointments" → cancel; staff confirm/complete); a11y smoke with `@axe-core/playwright` | `apps/*/test/**`, `e2e/**`, `playwright.config.ts` | P2-* | L | OPS-01 |
| P5-02 | Full CI: lint, typecheck, unit, integration (MySQL + Redis services), E2E, `npm audit`, gitleaks, build, Docker build; coverage gate; branch protection | `.github/workflows/ci.yml`, `.github/dependabot.yml` | P0-02 | M | OPS-02, SEC-20 |
| P5-03 | Dockerfiles (API, worker, web standalone) and `docker-compose.yml` (mysql, redis, api, worker, web, nginx); dev override with a Mongo replica set while Phase 3 is pending | `apps/api/Dockerfile`, `apps/web/Dockerfile`, `docker-compose*.yml`, `deploy/nginx.conf` | P3-01 | M | OPS-04 |
| P5-04 | Graceful shutdown (SIGTERM: stop accepting, drain 10 s, close DB/Redis/queue); `unhandledRejection` → log + exit; `/health/live`, `/health/ready` | `server.js`, `http/routes/health.js` | P2-01 | S | OPS-04, API-06, F-36 |
| P5-05 | Observability: Sentry (API + web, PII scrubbing), uptime check on `/health/ready`, alert rules (5xx rate > 1% over 5 min, queue DLQ > 0, login-failure spike), MySQL slow-query log ≥ 200 ms | `infra/sentry.js`, `apps/web/sentry.*.config.ts`, ops docs | P1-07 | M | OPS-05, F-38 |
| P5-06 | Backups: nightly encrypted logical dump + binlog PITR, off-site, 30-day retention; **monthly automated restore test** | `deploy/backup/*.sh`, CI scheduled workflow | P3-05 | M | OPS-06, F-37 |
| P5-07 | Repo hygiene: `.editorconfig`, Prettier, `CODEOWNERS`, PR template with a security checklist, Renovate/Dependabot grouping; complete `.env.example` (`NODE_ENV`, `CLINIC_TZ`, `REDIS_URL`, `DATABASE_URL`, …) | root | – | S | OPS-07 |

### Coverage targets

| Area | Target |
|---|---|
| `domain/`, `services/` | ≥ 90% lines, ≥ 80% branches |
| `repositories/mysql` | Contract suite (every method), not a line target |
| `http/` | Every route: happy path, auth 401/403, validation 400/422 |
| Web `lib/`, hooks, forms | ≥ 70% |
| E2E | The booking critical path, plus a staff confirm/complete path |

### CI pipeline (P5-02)

```yaml
# .github/workflows/ci.yml
name: ci
on:
  pull_request:
  push: { branches: [main] }
permissions: { contents: read }
concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }

jobs:
  lint-typecheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version-file: .nvmrc, cache: npm }
      - run: npm ci
      - run: npm run lint --workspaces --if-present
      - run: npx prettier --check .
      - run: npx tsc --noEmit -p apps/web

  test-api:
    runs-on: ubuntu-latest
    env: { TZ: UTC, NODE_ENV: test }
    services:
      mysql:
        image: mysql:8.4
        env: { MYSQL_ROOT_PASSWORD: root, MYSQL_DATABASE: ibtisama_test }
        ports: ['3306:3306']
        options: >-
          --health-cmd="mysqladmin ping -proot" --health-interval=5s --health-timeout=3s --health-retries=20
      redis:
        image: redis:7-alpine
        ports: ['6379:6379']
        options: --health-cmd="redis-cli ping" --health-interval=5s --health-retries=20
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version-file: .nvmrc, cache: npm }
      - run: npm ci
      - run: npx knex migrate:latest
        working-directory: apps/api
        env: { DATABASE_URL: mysql://root:root@127.0.0.1:3306/ibtisama_test }
      - run: npm test -w @ibtisama/api -- --coverage
        env:
          DATABASE_URL: mysql://root:root@127.0.0.1:3306/ibtisama_test
          REDIS_URL: redis://127.0.0.1:6379
          JWT_SECRET: ci-only-secret-ci-only-secret-ci-only-secret
      - uses: actions/upload-artifact@v4
        with: { name: api-coverage, path: apps/api/coverage }

  test-web:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version-file: .nvmrc, cache: npm }
      - run: npm ci
      - run: npm test -w @ibtisama/web -- --coverage
      - run: npm run build -w @ibtisama/web

  e2e:
    needs: [test-api, test-web]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: docker compose -f docker-compose.yml -f docker-compose.ci.yml up -d --build --wait
      - uses: actions/setup-node@v4
        with: { node-version-file: .nvmrc, cache: npm }
      - run: npm ci && npx playwright install --with-deps chromium
      - run: npx playwright test
      - if: failure()
        uses: actions/upload-artifact@v4
        with: { name: playwright-report, path: playwright-report }

  security:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }          # full history for secret scanning
      - uses: actions/setup-node@v4
        with: { node-version-file: .nvmrc, cache: npm }
      - run: npm ci
      - run: npm audit --omit=dev --audit-level=high
      - name: gitleaks (CLI, no licence needed)
        run: docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest detect --source /repo --redact --exit-code 1

  docker:
    needs: [lint-typecheck, test-api, test-web]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: docker build -f apps/api/Dockerfile -t ibtisama-api:${{ github.sha }} .
      - run: docker build -f apps/web/Dockerfile --build-arg API_ORIGIN=http://api:5000 -t ibtisama-web:${{ github.sha }} .
```

### Containers (P5-03)

```dockerfile
# apps/api/Dockerfile (build context = repo root)
FROM node:22-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
RUN npm ci --omit=dev --workspace=@ibtisama/api --include-workspace-root=false

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=deps /repo/node_modules ./node_modules
COPY packages/contracts packages/contracts
COPY apps/api apps/api
USER node
WORKDIR /repo/apps/api
EXPOSE 5000
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO- http://127.0.0.1:5000/api/health/live || exit 1
CMD ["node", "src/server.js"]
```
```dockerfile
# apps/web/Dockerfile (build context = repo root; next.config.ts sets output: 'standalone' + turbopack.root)
FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
RUN npm ci --workspace=@ibtisama/web
COPY packages/contracts packages/contracts
COPY apps/web apps/web
ARG API_ORIGIN                      # rewrites are resolved at build time
ENV API_ORIGIN=$API_ORIGIN NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w @ibtisama/web

FROM node:22-alpine
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
```
```yaml
# docker-compose.yml (production-like; secrets via env files outside git)
services:
  mysql:
    image: mysql:8.4
    command: ["--default-time-zone=+00:00", "--character-set-server=utf8mb4", "--collation-server=utf8mb4_0900_ai_ci",
              "--transaction-isolation=READ-COMMITTED", "--binlog-expire-logs-seconds=1209600",
              "--slow-query-log=ON", "--long-query-time=0.2"]
    environment:
      MYSQL_ROOT_PASSWORD_FILE: /run/secrets/mysql_root
      MYSQL_DATABASE: ibtisama
    secrets: [mysql_root]
    volumes: [mysql-data:/var/lib/mysql, ./deploy/mysql/init:/docker-entrypoint-initdb.d:ro]
    healthcheck:
      test: ["CMD-SHELL", "mysqladmin ping -uroot -p\"$$(cat /run/secrets/mysql_root)\" --silent"]
      interval: 5s
      retries: 30
  redis:
    image: redis:7-alpine
    command: ["redis-server", "--appendonly", "yes"]
    volumes: [redis-data:/data]
    healthcheck: { test: ["CMD", "redis-cli", "ping"], interval: 5s, retries: 20 }
  api:
    build: { context: ., dockerfile: apps/api/Dockerfile }
    env_file: [./deploy/env/api.env]
    depends_on: { mysql: { condition: service_healthy }, redis: { condition: service_healthy } }
  worker:
    build: { context: ., dockerfile: apps/api/Dockerfile }
    command: ["node", "src/worker.js"]
    env_file: [./deploy/env/api.env]
    depends_on: { redis: { condition: service_healthy } }
  web:
    build: { context: ., dockerfile: apps/web/Dockerfile, args: { API_ORIGIN: "http://api:5000" } }
    depends_on: [api]
  nginx:
    image: nginx:1.27-alpine
    ports: ["80:80", "443:443"]
    volumes: [./deploy/nginx.conf:/etc/nginx/nginx.conf:ro, ./deploy/certs:/etc/nginx/certs:ro]
    depends_on: [web, api]
volumes: { mysql-data: {}, redis-data: {} }
secrets: { mysql_root: { file: ./deploy/secrets/mysql_root.txt } }
```
`deploy/nginx.conf` terminates TLS 1.2+, redirects HTTP to HTTPS, sets HSTS, routes `/api/` to `api:5000` and everything else to `web:3000`, adds `X-Request-Id`, caps request size at 1 MB and enables gzip/brotli.

### Acceptance criteria & verification

- **P5-01:** Coverage gates enforced in CI. The Playwright suite passes three consecutive runs (no flakes).
- **P5-02:** A PR that adds a fake AWS key fails `security`. A PR with a high-severity `npm audit` finding fails. `main` is protected.
- **P5-03:** `docker compose up --wait` brings all services to healthy on a clean machine in < 3 min. The containers run as non-root (`docker exec api id -u` ≠ 0).
- **P5-04:** `docker compose stop api` during a 30 s load test (k6, 20 rps) gives 0 failed requests apart from new connections refused. `/health/ready` returns `503` when MySQL is stopped.
- **P5-05:** A deliberate `throw` in a test route appears in Sentry with request ID and without request body or cookies.
- **P5-06:** The scheduled restore job restores the latest backup into a scratch instance, row counts match the source within the backup window, and the result is posted to the ops channel. A failure alerts.

---

## 11. Phase 6: Missing features

Detailed designs, priorities and effort: [FEATURE_GAP_ANALYSIS.md](FEATURE_GAP_ANALYSIS.md). Phases 0–5 already deliver F-01, F-02, F-06, F-19, F-36, F-37, F-38 and F-39.

| Sub-phase | Features | Effort | Acceptance (summary) |
|---|---|---|---|
| **6a Operational completeness** | F-25 admin CRUD UI · F-07 time off & closures · F-08 cancel/reschedule/no-show · F-09 working-hours editor · F-28 clinic settings · F-10 booking policy · F-32 accessibility · F-34 error/empty states | ~4 weeks | Clinic staff run a full week (add dentist, set hours, block a day, book, reschedule, mark no-show) **without any API call by hand**; axe: 0 serious violations |
| **6b Compliance** | F-27 audit log + viewer · F-29 privacy/terms/consent · F-30 export & deletion · F-14 medical history & clinical alerts · F-18 consent forms | ~3–4 weeks | Every clinical read/write is audit-logged; DSR export delivered < 24 h; counsel sign-off on texts |
| **6c Patient experience** | F-20 reminders (SMS/WhatsApp/email) · F-21 preferences · F-03 email verification · F-31 Arabic/English · F-33 SEO · F-35 genuine reviews · F-05 dentist role · F-04 MFA for staff | ~4–5 weeks | No-show rate tracked before and after reminders; Lighthouse SEO ≥ 95 on public pages; staff MFA enforced |
| **Optional** | F-11, F-12, F-13, F-15–F-17, F-22–F-24, F-26, F-40 | case by case | Decide per business need (see FEATURE_GAP §6 scope warning and the ZATCA note) |

---

## 12. Finding → task traceability

| Finding | Task | | Finding | Task | | Finding | Task |
|---|---|---|---|---|---|---|---|
| SEC-01 | P0-03 | | BUG-01 | P0-07, P3-01 | | PERF-01 | P4-01 |
| SEC-02 | P1-06 | | BUG-02 | P0-07, P3-02 | | PERF-02 | P4-02 |
| SEC-03 | P0-04 | | BUG-03 | P0-07 | | PERF-03 | P0-07 (indexes), P3-01 |
| SEC-04 | P0-03 | | BUG-04 | P0-09, P4-06 | | PERF-04 | P4-04 |
| SEC-05 | P1-01 | | BUG-05 | P0-07 | | PERF-05 | P4-04 |
| SEC-06 | P1-06 | | BUG-06 | P0-07, P0-10 | | PERF-06 | P2-02 |
| SEC-07 | P0-08 | | BUG-07 | P0-08, F-14 | | PERF-07 | P4-09 |
| SEC-08 | P1-05 | | BUG-08 | P0-03 | | DB-01 | P0-07, P3-01 |
| SEC-09 | P0-06 | | BUG-09 | P0-10, P1-03 | | DB-02 | P3-01 |
| SEC-10 | P1-03 | | BUG-10 | P0-09 | | DB-03 | P3-01 |
| SEC-11 | P0-10 | | BUG-11 | P0-07 | | DB-04 | P0-04 |
| SEC-12 | P0-04, P1-02 | | BUG-12 | P1-04 | | DB-05 | P3-01 |
| SEC-13 | P1-02 | | BUG-13 | P1-03 | | DB-06 | P3-01 |
| SEC-14 | P1-09, P4-08 | | BUG-14 | P1-04 | | CQ-01 | P2-01 |
| SEC-15 | P0-05 | | BUG-15 | P0-07, P2-02 | | CQ-02 | P2-02, P2-03 |
| SEC-16 | P1-06 | | BUG-16 | F-28 | | CQ-03..05 | P2-04 |
| SEC-17 | P1-08 | | BUG-17 | P0-10 | | CQ-06 | P2-04, P4-01 |
| SEC-18 | P1-08 | | API-01, 02 | P2-05 | | CQ-07 | P2-06 |
| SEC-19 | P1-07, F-27 | | API-03 | P1-04 | | OPS-01 | P0-01, P5-01 |
| SEC-20 | P5-02 | | API-04 | P1-03, P2-03 | | OPS-02 | P0-02, P5-02 |
| | | | API-05 | P4-05 | | OPS-03 | P0-11 |
| | | | API-06 | P5-04 | | OPS-04 | P5-03, P5-04 |
| | | | API-07 | P1-09 | | OPS-05 | P1-07, P5-05 |
| | | | API-08 | P4-07 | | OPS-06 | P5-06 |
| | | | | | | OPS-07 | P5-07 |
| | | | | | | OPS-08 | P0-07, P3-06 |
