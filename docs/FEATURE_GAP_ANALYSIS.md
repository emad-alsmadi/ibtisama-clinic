# Feature Gap Analysis: Ibtisama Dental Clinic

> Companion to [AUDIT_REPORT.md](AUDIT_REPORT.md), [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) and [MYSQL_MIGRATION.md](MYSQL_MIGRATION.md).
> Baseline: commit `47ebd26` (`main`). Stack: Express 4 + Mongoose 8 API (`apps/api`), Next.js 16.2 + React 19.2 web (`apps/web`).

## Table of contents

1. [How to read this document](#1-how-to-read-this-document)
2. [What the system does today](#2-what-the-system-does-today)
3. [Summary matrix](#3-summary-matrix)
4. [Authentication & access control](#4-authentication--access-control)
5. [Scheduling](#5-scheduling)
6. [Patients & clinical records](#6-patients--clinical-records)
7. [Notifications](#7-notifications)
8. [Billing](#8-billing)
9. [Administration](#9-administration)
10. [Compliance & UX](#10-compliance--ux)
11. [Operations](#11-operations)
12. [Suggested order](#12-suggested-order)

---

## 1. How to read this document

- **Priority.** *Must* means the clinic cannot safely run the product in production without it. *Should* means it is expected of a professional clinic system and has a clear payoff. *Could* is valuable but optional for a single-branch clinic.
- **Effort.** S ≤ 2 days, M ≤ 1–2 weeks, L > 2 weeks, for one developer who knows the codebase.
- **Status.** *Missing*, *Partial* (some code exists) or *Broken* (exists but does not work; see the audit finding ID).
- Technical designs assume the target architecture in the implementation plan: a layered API (routes → controllers → services → repositories) on MySQL 8, Redis for rate limits and jobs, and the existing Next.js App Router front end. Every new endpoint goes under `/api/v1`.
- Scope check: the clinic has one branch and a handful of dentists. Designs avoid infrastructure the clinic would not use.

## 2. What the system does today

Verified by reading every file under `apps/api/src` and `apps/web/src`, and by exercising the API (see the audit report's reproduction log).

| Area | Present today | Where |
|---|---|---|
| Accounts | Register, login, logout (clears cookie only), view/edit own profile | `apps/api/src/controllers/authController.js`, `apps/web/src/app/{login,register,profile}` |
| Password reset | Email link with token (weak token: audit **SEC-04**) | `authController.js:119-159`, `apps/web/src/app/reset-password/[userId]/[token]/page.tsx` |
| Roles | `patient`, `receptionist`, `admin`; static permission map | `apps/api/src/config/permissions.js` |
| Service catalogue | Public list/search/filter/detail; admin CRUD **API only** (admin UI is read-only) | `serviceController.js`, `apps/web/src/app/admin/services/page.tsx` |
| Dentists | Public list/detail; weekly working-hours template; admin CRUD **API only** | `dentistController.js`, `models/Dentist.js` |
| Availability | Slot generation per dentist/day/service duration | `utils/slots.js`, `appointmentController.js:12-42` |
| Blocked time | `BlockedSlot` model is read by availability, but **no endpoint or UI creates one** | `models/BlockedSlot.js` |
| Booking | Patient 4-step wizard; admin booking **API only** (`useAdminBookAppointment` is never used) | `apps/web/src/app/book/page.tsx`, `hooks/appointments/useAppointments.ts:117` |
| Lifecycle | Confirm and complete (admin UI); patient cancel with N-hour policy; staff cancel via API only; `no_show` status exists but nothing sets it | `appointmentController.js:209-259` |
| Notifications | Synchronous booking-confirmation email; reset email | `utils/email.js` |
| Admin | Dashboard (today, "week" count, top services), appointment table with filters, patient list | `apps/web/src/app/admin/*` |
| Patient notes | One free-text `medicalNotes` field shared by patient and staff (audit **BUG-07**) | `models/User.js:15` |
| Public site | Home, services, dentists, about, contact (map placeholder "coming soon") | `apps/web/src/app/*` |
| Language | Arabic only, RTL | `apps/web/src/app/layout.tsx:22` |

## 3. Summary matrix

| # | Feature | Area | Status | Priority | Effort |
|---|---|---|---|---|---|
| F-01 | Secure password reset (crypto token, hashed, single use, revokes sessions) | Auth | Broken | **Must** | S |
| F-02 | Session revocation: short access token + rotating refresh token | Auth | Missing | **Must** | M |
| F-03 | Email verification | Auth | Missing | Should | S |
| F-04 | MFA (TOTP) for admin and receptionist | Auth | Missing | Should | M |
| F-05 | `dentist` role + RBAC permissions matrix + user management | Auth/Admin | Partial | Should | M |
| F-06 | Double-booking prevention (transactional) | Scheduling | Broken | **Must** | S–M |
| F-07 | Dentist time off, clinic holidays, blocked slots (API + UI) | Scheduling | Partial | **Must** | M |
| F-08 | Staff cancel / reschedule / no-show; patient reschedule | Scheduling | Partial | **Must** | M |
| F-09 | Working-hours editor with validation (breaks, multiple shifts) | Scheduling | Partial | Should | M |
| F-10 | Booking policy engine (lead time, horizon, cancel window, per-patient caps) | Scheduling | Partial | Should | S |
| F-11 | Waiting list | Scheduling | Missing | Could | M |
| F-12 | Multi-branch / chair (resource) scheduling | Scheduling | Missing | Could | L |
| F-13 | Structured patient profile (DOB, gender, national ID/iqama, emergency contact) | Patients | Partial | Should | S |
| F-14 | Medical history & allergies (patient-reported vs clinician-verified) | Patients | Broken | **Must** | M |
| F-15 | Clinical notes per visit, treatment plans | Patients | Missing | Could | L |
| F-16 | Dental chart (tooth-level records) | Patients | Missing | Could | L |
| F-17 | Attachments (X-rays, documents) in secure storage | Patients | Missing | Could | M |
| F-18 | Consent forms (treatment & data processing) | Patients/Compliance | Missing | Should | M |
| F-19 | Reliable notifications via background jobs (email) | Notifications | Partial | **Must** | S |
| F-20 | Reminders 24 h / 2 h before (SMS / WhatsApp / email) | Notifications | Missing | Should | M |
| F-21 | Notification preferences & opt-out | Notifications | Missing | Should | S |
| F-22 | Price list management (exists as `priceEstimate`) | Billing | Partial | Should | S |
| F-23 | Invoices, payments, receipts | Billing | Missing | Could | L |
| F-24 | Insurance claims | Billing | Missing | Could | L |
| F-25 | Admin CRUD UI for services and dentists | Admin | Missing (API exists) | **Must** | M |
| F-26 | Reports & charts (utilisation, no-show rate, revenue) | Admin | Partial | Should | M |
| F-27 | Audit log + viewer | Admin/Compliance | Missing | **Must** | M |
| F-28 | Clinic settings (hours, policies, contact info) in DB | Admin | Missing (hard-coded) | Should | S |
| F-29 | Privacy policy, terms, consent capture at sign-up | Compliance | Missing | **Must** | S |
| F-30 | Data subject requests: export & deletion/anonymisation | Compliance | Missing | **Must** | M |
| F-31 | Arabic/English i18n | UX | Missing | Should | M |
| F-32 | Accessibility (labels, dialog semantics, focus, contrast) | UX | Partial | **Must** | S–M |
| F-33 | SEO for public pages (SSR, metadata, sitemap, schema.org) | UX | Missing | Should | M |
| F-34 | Error, empty and not-found states | UX | Partial | Should | S |
| F-35 | Genuine reviews (replace hard-coded testimonials and admin-set ratings) | UX/Compliance | Missing | Should | M |
| F-36 | Health/readiness probes | Ops | Partial | **Must** | S |
| F-37 | Backups with tested restore | Ops | Missing | **Must** | S–M |
| F-38 | Monitoring, error tracking, structured logs | Ops | Missing | **Must** | S–M |
| F-39 | Safe admin seeding / first-admin bootstrap | Ops | Broken | **Must** | S |
| F-40 | Feature flags | Ops | Missing | Could | S |

**Must count: 17.** Of these, 11 are fixes or completions of features that already partly exist (F-01, F-02, F-06, F-07, F-08, F-14, F-19, F-25, F-32, F-36, F-39). This is the cheapest value to unlock.

---

## 4. Authentication & access control

### F-01 Secure password reset (Must, S, Broken)
**Why.** Reset tokens come from `Math.random()` (`apps/api/src/utils/jwt.js:15`). They are stored in plain text, compared with `!==`, and never invalidate existing JWTs. The lookup also accepts MongoDB operators, which lets anyone enumerate accounts (audit **SEC-03/SEC-04**).
**Design.**
- Table `password_reset_tokens(id, user_id FK, token_hash CHAR(64) UNIQUE, expires_at, used_at, created_ip)`.
- Token = `crypto.randomBytes(32).toString('base64url')`. Store `sha256(token)` only. TTL 30 min, single use. Mark all of the user's other tokens used when one is consumed.
- `POST /api/v1/auth/password/forgot {email}`: always `202` with the same body. Sending happens in a background job, so timing does not reveal whether the account exists.
- `POST /api/v1/auth/password/reset {token, password}`: drop `userId` from the URL. On success, increment `users.token_version` (logs out every session, see F-02) and send a "your password was changed" email.
- UI: the route becomes `/reset-password?token=…`. Add a password-strength hint (min 10 chars, zxcvbn-style check optional).

### F-02 Session revocation (Must, M, Missing)
**Why.** Logout only clears a cookie. The same token is also kept in `localStorage` (`apps/web/src/providers/AuthProvider.tsx:44`) and stays valid for 7 days after logout, password change or role removal (verified, audit **SEC-06**). Roles are baked into the token, so a demoted admin keeps admin rights until expiry.
**Design.**
- Access JWT 15 min (claims: `sub`, `ver` = `token_version`; **no roles**, which are loaded per request with a 60 s in-process cache).
- Refresh token: random 256-bit value in an `httpOnly; Secure; SameSite=Strict; Path=/api/v1/auth` cookie, stored hashed in `refresh_tokens(id, user_id, token_hash, family_id, expires_at, revoked_at, replaced_by, user_agent, ip)`. Rotate on every use. Reuse of a revoked token revokes the whole family.
- `POST /auth/refresh`, `POST /auth/logout` (revoke current family), `POST /auth/logout-all` (bump `token_version`).
- Front end: stop storing tokens in `localStorage`. Serve the API through a Next.js rewrite (`/api/:path*` → API) so cookies are first-party. The axios interceptor retries once after `/auth/refresh` on `401`.

### F-03 Email verification (Should, S)
**Why.** Anyone can book with any email address. That allows fake bookings that block real patients' slots, and confirmation emails going to third parties.
**Design.** `users.email_verified_at`. A signed single-use token (same table pattern as F-01, `purpose` column). Unverified users can browse and see slots, but `POST /appointments` returns `403 email_not_verified`. A "Resend" button is rate-limited to 3 per hour.

### F-04 MFA for staff (Should, M)
**Why.** Admin and receptionist accounts can read every patient's medical notes and PII.
**Design.** TOTP (RFC 6238) using `otplib`, with 10 one-time recovery codes (hashed). `users.mfa_secret_enc` uses field-level encryption (see audit **SEC-14**). Enforce it for `admin` and `receptionist` with a 7-day grace period. Login becomes two-step: `POST /auth/login` returns `{mfaRequired, mfaToken}`, then `POST /auth/mfa/verify`.

### F-05 Dentist role, RBAC matrix, user management (Should, M, Partial)
**Why.** Dentists are not users, so they cannot see their own schedule. `requireRole` and `authorize` coexist (`apps/api/src/middlewares/auth.js:37-62`). A *read* permission gates a *write* (`PATCH /patients/:id/notes` uses `users:read`, audit **SEC-07**). There is no UI to create staff or change roles.
**Design.**
- Add role `dentist`, with `dentists.user_id` (nullable FK, unique). The dentist sees `GET /api/v1/me/schedule` and appointments where `dentist_id = me`.
- Single permission check (`authorize('appointments:manage')`). Drop `requireRole`.
- Matrix (✓ = allowed, *own* = only own records):

| Permission | patient | dentist | receptionist | admin |
|---|---|---|---|---|
| appointments:read | own | own patients | ✓ | ✓ |
| appointments:write (book) | own | – | ✓ | ✓ |
| appointments:manage (confirm/cancel/no-show/reschedule) | cancel own | own | ✓ | ✓ |
| patients:read (PII) | own | own patients | ✓ | ✓ |
| clinical:read / clinical:write | – | own patients | – | read |
| catalogue:write (services, dentists, hours, time off) | – | own time off | time off | ✓ |
| users:manage (roles, deactivate) | – | – | – | ✓ |
| audit:read | – | – | – | ✓ |

- UI `/admin/users`: list, invite staff (email link), change roles, deactivate (`users.disabled_at`; login refused). Every change is written to the audit log (F-27).

---

## 5. Scheduling

### F-06 Double-booking prevention (Must, S–M, Broken)
**Why.** Two concurrent bookings with different start times can overlap. I reproduced this: an extraction at 10:00–11:00 and a check-up at 10:30–11:00 were both accepted. Separately, a cancelled slot can never be booked again because the unique index includes cancelled rows (audit **BUG-01/BUG-02**).
**Design.** On MySQL: a transaction that locks the dentist row (`SELECT … FOR UPDATE`), checks overlap against non-cancelled appointments and blocked periods, then inserts. A generated column `active_slot_starts_at` with `UNIQUE(dentist_id, active_slot_starts_at)` is a second line of defence. Full DDL is in [MYSQL_MIGRATION.md §5](MYSQL_MIGRATION.md#5-target-schema-ddl). Interim MongoDB fix: a partial unique index plus a transaction that touches the dentist document. Both are in the implementation plan, task **P0-07**.

### F-07 Time off, holidays, blocked slots (Must, M, Partial)
**Why.** `BlockedSlot` is read by availability (`dentistController.js:78`, `appointmentController.js:25`) but nothing writes it. A dentist's sick day or a public holiday (e.g. Eid) can only be handled by deactivating the dentist.
**Design.**
- `blocked_periods(id, dentist_id NULL = whole clinic, starts_at, ends_at, reason, created_by)`.
- `GET/POST/DELETE /api/v1/dentists/:id/blocked-periods` and `/api/v1/clinic/closures`.
- Creating a block that overlaps existing appointments returns `409` with the list of conflicts. The UI then offers to notify and cancel them, or reschedule.
- UI: a calendar view in `/admin/dentists/[id]` showing week view, drag to block.

### F-08 Cancel / reschedule / no-show (Must, M, Partial)
**Why.** The admin table can only confirm and complete (`apps/web/src/app/admin/appointments/page.tsx:98-107`). Staff cannot cancel from the UI, nobody can reschedule, and `no_show` is never set. The state machine is unenforced: a cancelled appointment can be confirmed or completed (audit **BUG-05**).
**Design.**
- Explicit transitions: `pending → confirmed | cancelled`, `confirmed → completed | cancelled | no_show`. Terminal states: `completed`, `cancelled`, `no_show`. `completed` and `no_show` are allowed only after `starts_at`.
- `PATCH /api/v1/appointments/:id` with `{action: 'confirm'|'cancel'|'complete'|'no_show', reason?}` → `409 invalid_transition` otherwise.
- `POST /api/v1/appointments/:id/reschedule {startsAt}` uses the same locked transaction as booking. It keeps history via `appointment_events(appointment_id, from_status, to_status, actor_id, at, payload JSON)`, which also feeds the audit log.
- Patients can reschedule under the same window rule as cancellation.

### F-09 Working-hours editor (Should, M, Partial)
**Why.** Hours are free strings with no validation. `slotMinutes: 0` hangs the whole API process (verified, audit **SEC-09**). Breaks (e.g. prayer times or lunch) and split shifts are impossible because one interval per day is the maximum (`.find()` picks the first).
**Design.** `dentist_working_hours(dentist_id, day_of_week, start_time, end_time, slot_minutes)` with CHECK constraints and no unique constraint per day, so multiple shifts per day are allowed. A validation schema enforces `HH:MM`, `end > start` and `slot_minutes ∈ {10,15,20,30,45,60}`. The UI is a weekly grid in the dentist admin page.

### F-10 Booking policy (Should, S, Partial)
**Why.** Today a patient can book a slot that already passed today (verified, audit **BUG-03**), book months ahead, or hold unlimited future appointments. Policy lives in env vars (`AUTO_CONFIRM`, `CANCEL_HOURS_BEFORE`).
**Design.** A `clinic_settings` row (F-28) with `min_lead_minutes` (e.g. 60), `max_horizon_days` (e.g. 90), `cancel_window_hours`, `max_active_bookings_per_patient` (e.g. 3) and `auto_confirm`. The booking service enforces all of them. Slot generation hides slots inside the lead time.

### F-11 Waiting list (Could, M)
**Design.** `waitlist_entries(patient_id, dentist_id NULL, service_id, date_from, date_to, created_at, notified_at)`. When an appointment is cancelled, a job finds the first matching entry and sends a time-limited "claim this slot" link (signed, 30 min).

### F-12 Multi-branch / chair scheduling (Could, L)
**Why.** Not needed for one branch. Design the schema so it can be added without rework: nullable `branch_id` on `dentists`, `blocked_periods`, `clinic_settings`, and a `resources(chairs)` table if two dentists ever share chairs.

---

## 6. Patients & clinical records

> **Scope warning.** F-15 to F-17 turn a booking site into an electronic dental record. That raises the regulatory bar (retention, access logging, encryption, clinician sign-off). Decide deliberately whether the clinic wants that, or would rather integrate an existing practice-management system and keep this product focused on booking and patient communication.

### F-13 Structured patient profile (Should, S, Partial)
`patient_profiles(user_id PK, date_of_birth, gender, national_id_enc, emergency_contact_name, emergency_contact_phone, preferred_language)`. National ID is encrypted at field level. Phone is normalised to E.164 (today `phone` is any string of ≥ 9 chars).

### F-14 Medical history & allergies (Must, M, Broken)
**Why.** A patient's self-reported notes and the clinic's notes share one column. A patient saving their profile silently overwrites what reception wrote (verified, audit **BUG-07**). For allergies this is a patient-safety issue.
**Design.**
- `patient_reported_history(user_id, conditions TEXT, medications TEXT, allergies TEXT, updated_at)`, editable by the patient.
- `clinical_alerts(id, patient_id, type ENUM('allergy','condition','medication','other'), description, severity, verified_by, verified_at, active)`, editable by staff only, never by the patient.
- The appointment view shows active alerts prominently to staff.
- Both are encrypted at rest (field-level, audit **SEC-14**) and every read is written to the audit log.

### F-15 Clinical notes & treatment plans (Could, L)
`visit_notes(appointment_id, author_id, body_enc, signed_at)` are immutable after signing; amendments are new rows. `treatment_plans(patient_id, status, items[] → treatment_plan_items(service_id, tooth, estimate, status))`.

### F-16 Dental chart (Could, L)
`tooth_records(patient_id, tooth_code (FDI two-digit), surface SET('M','O','D','B','L'), condition, recorded_at, appointment_id)`. The UI is an interactive SVG odontogram. Only worth building if F-15 is adopted.

### F-17 Attachments / X-rays (Could, M)
S3-compatible object storage with server-side encryption and private buckets. Uploads use pre-signed `PUT` URLs (≤ 20 MB, `image/jpeg|png|dicom`, content-type checked server-side after upload). Downloads use pre-signed `GET` URLs that expire in 5 min. `attachments(id, patient_id, appointment_id, object_key, mime, size, sha256, uploaded_by)`. Never serve from a public path.

### F-18 Consent forms (Should, M)
`consent_templates(id, kind, version, body_md, active)`, `consents(patient_id, template_id, version, signed_at, ip, signature_png_key?)`. Treatment consent is captured before the procedure. Data-processing consent is captured at registration (F-29).

---

## 7. Notifications

### F-19 Reliable delivery via background jobs (Must, S, Partial)
**Why.** Emails are sent inside the request after the appointment is saved. If SMTP fails, the patient sees a `500` but the appointment exists, so a retry hits `409` (audit **BUG-04**). The SMTP transport also ignores `.env` because it is created before `dotenv.config()` runs (verified, audit **BUG-08**).
**Design.** BullMQ on the Redis instance already introduced for rate limiting. Queue `notifications` with 5 retries and exponential backoff. Booking commits first and enqueues second. The transactional outbox pattern is unnecessary at this scale; enqueue after commit and log enqueue failures.

### F-20 Reminders (Should, M)
A repeatable job every 5 min selects confirmed appointments with `starts_at` within the reminder windows (24 h, 2 h) and `reminder_24h_sent_at IS NULL`, then sends. Channels sit behind a `NotificationChannel` interface (`send(to, template, data)`) with `EmailChannel` (nodemailer) and `SmsChannel`/`WhatsAppChannel` (provider adapter; Saudi senders need a registered sender ID). Adding a channel means adding a class, not editing the booking service (open-closed principle). Include an `.ics` calendar attachment in the confirmation email (cheap, high value).

### F-21 Preferences (Should, S)
`notification_preferences(user_id, channel, kind, enabled)`. Transactional messages (booking confirmation, password reset) cannot be disabled. Reminders and marketing can. An unsubscribe link with a signed token sits in every non-transactional email.

---

## 8. Billing

### F-22 Price list (Should, S, Partial)
`priceEstimate` exists. Store money as `DECIMAL(10,2)` plus `currency CHAR(3) DEFAULT 'SAR'`, and add `vat_rate`. Display "from X SAR (excl. VAT)" consistently.

### F-23 Invoices, payments, receipts (Could, L)
**Constraint.** In Saudi Arabia, tax invoices must comply with ZATCA e-invoicing (FATOORA). Building a compliant invoicing engine in-house is expensive. Integrate a certified e-invoicing/POS provider and store references (`invoices(id, appointment_id, provider_ref, total, vat, status)`). Collect online payments through a PCI-DSS-compliant hosted checkout (no card data touches this system).

### F-24 Insurance (Could, L)
Store `insurance_policies(patient_id, provider, member_no_enc, valid_to)` for reception's reference. Claims submission is a separate integration project.

---

## 9. Administration

### F-25 Admin CRUD UI for services & dentists (Must, M, Missing)
**Why.** `POST/PUT/DELETE /api/services|dentists` exist (`apps/api/src/routes/serviceRoutes.js:17-19`, `dentistRoutes.js:19-21`), but the admin pages only list (`apps/web/src/app/admin/services/page.tsx`, `dentists/page.tsx`). Today the clinic cannot add a dentist without calling the API by hand.
**Design.** Forms with react-hook-form + zod, sharing schemas with the API (see implementation plan P2-03). Use soft delete (`is_active`) as today. Assign services to dentists with a multi-select. Edit working hours (F-09) and time off (F-07). Avatar upload goes to object storage (F-17 infra) instead of free-text URLs.

### F-26 Reports & charts (Should, M, Partial)
**Why.** The dashboard's "bookings this week" actually counts every appointment from 7 days ago onwards, *including future ones* (audit **BUG-10**).
**Design.** `GET /api/v1/reports/summary?from&to` returns bookings by day, utilisation per dentist (booked minutes ÷ available minutes), no-show and cancellation rates, top services, and estimated revenue. Add `recharts` (~100 KB gz, only on `/admin/reports`, loaded with `next/dynamic`). Justified only by this page. MySQL handles this with `GROUP BY` on the `(starts_at, status)` index, so no warehouse is needed.

### F-27 Audit log + viewer (Must, M, Missing)
**Why.** Staff can read and edit medical notes with no trace. A medical-data system needs an answer to "who saw or changed what, and when".
**Design.** `audit_logs(id, at, actor_id, actor_role, action, entity_type, entity_id, ip, user_agent, request_id, changes JSON)`. Write it from services (not routes) for: login success/failure, MFA, password reset, role change, every appointment transition, every read and write of clinical data, and exports. Append-only: the DB user cannot `UPDATE`/`DELETE` it, and logs never contain passwords or tokens. Viewer at `/admin/audit` with filters, admin only. Retention: per legal advice (often several years for medical records).

### F-28 Clinic settings (Should, S, Missing)
**Why.** Contact info and hours are hard-coded and contradict the seeded schedule. `CLINIC_INFO.hours` says Sunday–Thursday 9–17 and Friday 9–14 (`apps/web/src/lib/utils.ts:47`), but the seed opens Thursday 9–14 and closes Friday (`apps/api/src/seed.js:10-16`).
**Design.** `clinic_settings` (single row) with name, phone, email, address, geo, timezone, and policies (F-10). `GET /api/v1/clinic` is public and cached. The footer, contact page and slot generation all read from it.

---

## 10. Compliance & UX

> Not legal advice. The clinic is in Riyadh (`apps/web/src/lib/utils.ts:46`), so Saudi Arabia's Personal Data Protection Law (PDPL) applies, and it treats health data as sensitive. HIPAA/GDPR-style controls are a good engineering baseline. Have counsel confirm the exact obligations (consent wording, retention, cross-border hosting, breach notification).

### F-29 Privacy policy, terms, consent at sign-up (Must, S)
Static `/privacy` and `/terms` pages. The register form gets a required checkbox. `consents` (F-18) records the version accepted. The policy names the data processors used: hosting, email/SMS provider, error tracking.

### F-30 Data export & deletion (Must, M)
`POST /api/v1/me/data-export` runs a job that produces a JSON+PDF bundle, delivered as a time-limited link. `POST /api/v1/me/deletion-request` is reviewed by an admin. Records under a legal retention duty are kept but the account is anonymised (`full_name='Deleted user'`, email hashed, phone nulled). Every request is audit-logged.

### F-31 Arabic / English (Should, M)
`next-intl` with `/[locale]/…` routes (`ar` default, `en`). `dir` switches per locale. API error messages become stable `code`s plus localised `message` (see the API design section of the audit). Riyadh has a large non-Arabic-speaking patient base, so this widens reach.

### F-32 Accessibility (Must, S–M, Partial)
Found in code:
- Form `<label>`s are not associated with inputs (no `htmlFor`/`id`) in `login/page.tsx:63-70`, `register/page.tsx:62-69` and `profile/page.tsx:60-75`.
- Icon-only buttons have no accessible name: menu toggle `Navbar.tsx:99`, toast dismiss `ToastProvider.tsx:61`, modal close `ConfirmModal.tsx:53`. Admin confirm/complete buttons only have `title` (`admin/appointments/page.tsx:99-105`).
- The modal has no `role="dialog"`/`aria-modal`, focus trap or Escape handling (`ConfirmModal.tsx`).
- `reducedMotionProps` is defined but unused (`lib/motion.ts:25`); every page animates regardless of `prefers-reduced-motion`.
- Low-contrast text (`text-trust-navy/40`, `/50`) is widespread.

Fix with Radix UI Dialog (`@radix-ui/react-dialog`, accessible by construction), framer-motion `MotionConfig reducedMotion="user"`, and an `eslint-plugin-jsx-a11y` strict config. Target WCAG 2.2 AA.

### F-33 SEO for public pages (Should, M)
Every page, including home, services and dentists, is a client component (`'use client'`) that fetches after hydration. Crawlers and link previews see skeletons. Convert public pages to Server Components with `fetch(..., { next: { revalidate: 300 } })`, per-page `generateMetadata`, `sitemap.ts`, `robots.ts`, and schema.org `Dentist`/`MedicalClinic` JSON-LD. Prefer slug URLs for services (`/services/teeth-cleaning`; `slug` already exists).

### F-34 Error, empty and not-found states (Should, S, Partial)
Loading skeletons exist, but query errors are never rendered. With the API down, `/services` shows an empty grid and `/appointments/[id]` says "appointment not found". Add `error.tsx` and `not-found.tsx` per segment, an `ErrorState` component with retry, and distinguish `404` from network errors in hooks.

### F-35 Genuine reviews (Should, M)
Testimonials are hard-coded (`apps/web/src/lib/utils.ts:35-39`) and dentist `rating` is a free admin-set number (default `4.5`, `models/Dentist.js:20`). Presenting these as patient reviews is a consumer-protection and trust risk. Replace them with reviews collected after `completed` appointments (`reviews(appointment_id UNIQUE, rating 1-5, comment, published_at)`, moderated), and compute ratings from them. Until then, remove the rating display or label it.

---

## 11. Operations

| ID | Feature | Priority | Design |
|---|---|---|---|
| F-36 | Health/readiness | Must, S | `GET /api/health/live` → 200 if the process runs. `GET /api/health/ready` → 200 only if the DB (and Redis) answer within 1 s, else 503. Today `/api/health` returns 200 with `db: "disconnected"` (`apps/api/src/routes/healthRoutes.js:6-8`). |
| F-37 | Backups | Must, S–M | MySQL: nightly `mysqldump --single-transaction` + binlog retention for point-in-time recovery. Encrypt (age/GPG), ship off-host, keep 30 days. **Monthly automated restore test** into a scratch instance with row-count checks. Details in [MYSQL_MIGRATION.md §11](MYSQL_MIGRATION.md#11-backups--restore). |
| F-38 | Monitoring | Must, S–M | `pino` JSON logs with request IDs, Sentry for API and web, uptime check on `/ready`, MySQL slow-query log, alerts on 5xx rate and queue failures. |
| F-39 | Safe seeding | Must, S | `npm run seed` deletes **all users, services and dentists** (`apps/api/src/seed.js:98`) and leaves appointments orphaned. It refuses nothing in production. Split into `seed:demo` (refuses unless `NODE_ENV=development` and the DB name ends in `-dev`) and `create-admin` (an interactive CLI that creates one admin with a strong password and forces MFA enrolment). |
| F-40 | Feature flags | Could, S | Env-driven flags read through one `config.features` object (e.g. `FEATURE_WAITLIST`). A flag service is not justified at this size. |

## 12. Suggested order

The implementation plan sequences these as Phase 6. Recommended order inside it, by risk removed per effort:

1. **Already covered earlier in the plan:** F-01, F-02, F-06, F-19, F-36, F-38, F-39 (Phases 0–5).
2. **Operational completeness (Phase 6a):** F-25, F-07, F-08, F-09, F-28, F-10, F-32, F-34.
3. **Compliance (Phase 6b):** F-27, F-29, F-30, F-14, F-18, F-37 restore drills.
4. **Patient experience (Phase 6c):** F-20, F-21, F-03, F-31, F-33, F-35, F-05, F-04.
5. **Optional expansions (decide case by case):** F-11, F-13, F-15–F-17, F-22–F-24, F-26, F-12, F-40.
