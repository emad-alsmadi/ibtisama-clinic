# MongoDB → MySQL Migration Plan: Ibtisama Dental Clinic

| | |
|---|---|
| **Status** | Proposal, awaiting approval. Nothing in the repository has been changed; all code below lives in this document until Phase 3 starts |
| **Date** | 2026-12-10 |
| **Scope** | `apps/api` persistence layer: MongoDB 8 + Mongoose 8.24 → MySQL 8.4 LTS (InnoDB, utf8mb4, strict mode, UTC) |
| **Where it fits** | Phase 3 of [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) (tasks P3-01 … P3-06), after the Phase 0–2 fixes and the repository refactor |
| **Companion documents** | [AUDIT_REPORT.md](AUDIT_REPORT.md) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) · [FEATURE_GAP_ANALYSIS.md](FEATURE_GAP_ANALYSIS.md) |
| **Evidence** | The DDL, Knex migration, data-migration script, booking code, grants, TLS settings, backup script, binlog streaming and point-in-time restore were all executed against throwaway MongoDB 8.0.32 and MySQL 8.0.46 instances. What was not executed is marked **Untested** and listed in [Appendix A](#appendix-a-test-environment-and-evidence-log) |

> **Why MongoDB → MySQL and not SQLite → MySQL.** The audit brief assumed a Flask/SQLite back end. The repository is an Express + Mongoose (MongoDB) API ([AUDIT_REPORT §1](AUDIT_REPORT.md)), so this deliverable plans a MongoDB → MySQL migration. That is a larger change: the persistence layer is rewritten, not just re-pointed at a new driver.

## Table of contents

- [Summary](#summary)
- [1. Go / no-go: should the clinic migrate at all?](#1-go--no-go-should-the-clinic-migrate-at-all)
- [2. Target platform and server configuration](#2-target-platform-and-server-configuration)
- [3. Driver, connection pool and configuration](#3-driver-connection-pool-and-configuration)
- [4. API contract and identifiers](#4-api-contract-and-identifiers)
- [5. Target schema DDL](#5-target-schema-ddl)
- [6. Indexes, query plans and concurrency](#6-indexes-query-plans-and-concurrency)
- [7. Schema migrations with Knex](#7-schema-migrations-with-knex)
- [8. Data migration script](#8-data-migration-script)
- [9. Database users and privileges](#9-database-users-and-privileges)
- [10. Local development, CI and docker-compose](#10-local-development-ci-and-docker-compose)
- [11. Backups & restore](#11-backups--restore)
- [12. Cut-over runbook](#12-cut-over-runbook)
- [13. Post-migration monitoring](#13-post-migration-monitoring)
- [14. Risks and open questions](#14-risks-and-open-questions)
- [Appendix A. Test environment and evidence log](#appendix-a-test-environment-and-evidence-log)
- [Appendix B. Files this plan adds to the repository](#appendix-b-files-this-plan-adds-to-the-repository)

## Summary

**Recommendation: GO, as Phase 3, but not before the Phase 0–2 work.** The data is relational: patients, dentists, services and appointments with references between them. The current bugs (orphans, double bookings, cancelled slots that stay blocked, zone-less dates) are constraint and transaction problems that MySQL handles natively. The one condition is sequencing. Fix the bugs on MongoDB first (Phase 0), introduce the repository layer (Phase 2), and then swap the storage engine behind it. Doing both at once would make every regression ambiguous.

What the testing established:

| Area | Result |
|---|---|
| Schema ([§5](#5-target-schema-ddl)) | 10 tables, applied, rolled back and re-applied cleanly through Knex as a DDL-only user over verified TLS. Constraints reject the bad states found in the audit: a cancelled slot no longer blocks rebooking (BUG-01), a duplicate active start is rejected, `slotMinutes = 0` is rejected (SEC-09), and a case-variant duplicate email is rejected |
| Indexes ([§6.2](#62-query-plans-explain-analyze)) | On 60,004 appointments, the four hot queries read 16–64 rows instead of 39,000–60,000, at 0.1–1 ms instead of 15–70 ms |
| Booking concurrency ([§6.3](#63-concurrency-control-for-bookings)) | 20 concurrent overlapping bookings → **exactly 1 created**, 19 clean `slot_unavailable`. **Finding:** this holds only if the booking transaction runs at **READ COMMITTED**. Under MySQL's default REPEATABLE READ, a single plain read placed before the lock let **5 overlapping bookings** through |
| Data migration ([§8](#8-data-migration-script)) | Dry run and commit pass with matching row counts and SHA-256 checksums for every table; a second run is refused. Pre-flight caught all 4 corrupt records the audit's reproductions had created, and all 14 problems planted in a bad-data set. 100,000 appointments + 20,000 patients load and verify in **6.9 s** |
| Security ([§9](#9-database-users-and-privileges)) | Runtime account is DML-only: `DROP`, `CREATE`, `ALTER`, `TRUNCATE` and reading `mysql.user` are all denied. `REQUIRE SSL` refuses a plain-TCP login |
| Backups ([§11](#11-backups--restore)) | Encrypted nightly dump + continuous binlog streaming; **point-in-time restore to just before an accidental `DELETE` reproduced the exact pre-incident state** (row count and fingerprint). Full restore of the 100k-appointment database: 6.5 s |
| API contract ([§4](#4-api-contract-and-identifiers)) | No breaking change. IDs stay 24-hex strings (`public_id` keeps the ObjectId), JSON keeps `_id`, `date`, `startTime`, `endTime`. The front end needs no change |

Estimated effort (Phase 3 of the plan): **3–4 weeks for one developer**, plus a 30-day period with MongoDB kept read-only before decommissioning. The maintenance window for the cut-over itself is ≤ 30 minutes; the data load is seconds.

---

## 1. Go / no-go: should the clinic migrate at all?

### 1.1 Options compared

| Criterion | A. Stay on MongoDB (with Phase 0 fixes) | B. MySQL 8.4 (this plan) | C. PostgreSQL 16+ |
|---|---|---|---|
| Fit for the data | Works, but every relation is an unchecked `ObjectId` (DB-03) | Relational data in a relational engine; FKs, CHECKs and ENUMs enforce what Joi only checks on some paths (DB-04) | Same as B |
| No double booking | Partial unique index + multi-document transaction with a dentist write-lock. **Needs a replica set**, even in development | Row lock (`SELECT … FOR UPDATE`) + unique key; any MySQL works ([§6.3](#63-concurrency-control-for-bookings)) | Strongest: an `EXCLUDE USING gist` constraint makes overlaps impossible at the database level |
| Time handling | Strings `'YYYY-MM-DD'` + `'HH:MM'` (DB-02); fixable with a migration to `Date` | UTC `DATETIME` + clinic-zone conversion in one module | `timestamptz` |
| Reporting (dashboard, revenue, utilisation) | Aggregation pipelines | Plain SQL, easy to hand to BI tools | Plain SQL |
| Hosting in KSA (PDPL data residency) | Atlas regions or self-hosted | Widely available as a managed service in-region, or self-hosted | Widely available |
| Team familiarity | Current code | Requested by the brief; most common skill in the local market | Less common locally |
| Cost of change | None beyond Phase 0 | Phase 3: 3–4 developer-weeks | Same as B, and the brief asks for MySQL |

### 1.2 Decision

- **Do not migrate to "fix the bugs".** Every High finding has a MongoDB fix in Phase 0, and those fixes ship weeks before any migration could. The migration is justified by long-term integrity, reporting and hosting, not by urgency.
- **MySQL over PostgreSQL** because the brief specifies it and because the one technical advantage of PostgreSQL (a declarative no-overlap constraint) is matched in practice by the tested lock pattern in [§6.3](#63-concurrency-control-for-bookings). If the clinic has no MySQL preference, PostgreSQL is an equally valid target: the repository layer (P2) makes the choice reversible until P3-02.
- **No dual-write period.** For a single clinic, a short maintenance window outside opening hours is far simpler and safer than keeping two databases in sync. MongoDB stays untouched and read-only for 30 days as the rollback source.

### 1.3 Go criteria (all must hold before the cut-over in P3-05)

1. Phase 0–2 complete; the repository contract test suite passes on **both** drivers in CI (P3-02, P3-03).
2. CI runs the full API suite against `mysql:8.4`, including the 20-request booking race test **and** its "plain read before the lock" variant ([§6.3](#63-concurrency-control-for-bookings)).
3. Dry runs on an anonymised production snapshot report **0 blocking issues**, and every warning has an owner decision ([§8.2](#82-pre-flight-checks)).
4. The full runbook ([§12](#12-cut-over-runbook)) has been rehearsed on staging within the window budget.
5. Backups to the new database are configured, and one restore drill has passed ([§11](#11-backups--restore)).

---

## 2. Target platform and server configuration

### 2.1 Version

**MySQL 8.4 LTS.** MySQL 8.0 reached end of life in April 2026, so new deployments should not start on it. The 9.x "innovation" releases change every quarter, which is wrong for a clinic with no DBA. Nothing here needs more than MySQL 8.0.26 (CHECK constraints arrived in 8.0.16, `mysqldump --source-data` in 8.0.26). The tests ran on 8.0.46 because that is what the audit machine had. The CI job on `mysql:8.4` (P5-01) confirms them on the target before go-live.

8.4 differences that matter here:
- `mysql_native_password` is disabled by default. `mysql2` speaks `caching_sha2_password`, which needs TLS or RSA key exchange for the first login. That is one more reason for TLS ([§9](#9-database-users-and-privileges)).
- `mysqldump` writes `CHANGE REPLICATION SOURCE TO SOURCE_LOG_FILE=…, SOURCE_LOG_POS=…` instead of `CHANGE MASTER TO MASTER_LOG_FILE=…`. The restore procedure in [§11.4](#114-restore-and-point-in-time-recovery) accepts both.

### 2.2 Hosting

| Option | When | Notes |
|---|---|---|
| **Managed MySQL in a KSA region** (recommended) | The clinic has no one on call for database servers | Patching, automated snapshots and point-in-time recovery (PITR) are included. Still run the logical-dump job in [§11](#11-backups--restore) so a copy exists outside the provider, and keep the monthly restore drill |
| Self-hosted (`docker-compose` on a VM) | Single server, low budget | Use the configuration in [§2.3](#23-server-settings) and [§10](#10-local-development-ci-and-docker-compose). Backups, binlog streaming and upgrades become the team's job |

The data includes health information, so the database and every backup copy should stay in the Kingdom (PDPL; see AUDIT_REPORT SEC-14).

### 2.3 Server settings

These are 8.4 defaults unless noted. Pin them explicitly so a managed provider's defaults cannot drift.

```ini
[mysqld]
default_time_zone            = '+00:00'      # every DATETIME is UTC; the clinic zone is applied in the API
character_set_server         = utf8mb4
collation_server             = utf8mb4_0900_ai_ci
sql_mode                     = ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
default_storage_engine       = InnoDB
transaction_isolation        = READ-COMMITTED  # non-default; defence in depth for §6.3 (the code also sets it per transaction)
innodb_buffer_pool_size      = 1G             # the whole clinic dataset is < 100 MB (§8.6); 1 GB leaves room for years
innodb_flush_log_at_trx_commit = 1            # durability (default)
sync_binlog                  = 1              # durability (default)
binlog_format                = ROW            # default; required for safe READ COMMITTED + PITR
binlog_expire_logs_seconds   = 1209600        # 14 days locally; binlogs are also streamed off-host (§11)
max_connections              = 100
require_secure_transport     = ON             # when clients connect over a network (not for the single-host compose, §10)
local_infile                 = OFF
skip_name_resolve            = ON
slow_query_log               = ON
long_query_time              = 0.2
innodb_print_all_deadlocks   = ON
```

---

## 3. Driver, connection pool and configuration

### 3.1 Libraries

| Package | Why (see IMPLEMENTATION_PLAN §4) |
|---|---|
| `mysql2` 3.x | The maintained MySQL driver for Node: prepared statements, promise API, TLS, `caching_sha2_password` |
| `knex` 3.x | Query builder and migrations for plain-JS code: `.forUpdate()`, per-transaction isolation level, `knex_migrations` locking. No code generation step, which keeps the ESM/JS API simple. Prisma or Drizzle become reasonable if the API moves to TypeScript |

The tests used **knex 3.3.0** and **mysql2 3.26.5**.

### 3.2 `apps/api/knexfile.js` (tested)

```js
import 'dotenv/config';
import { readFileSync } from 'node:fs';

const ssl = process.env.DATABASE_SSL_CA
  ? { ca: readFileSync(process.env.DATABASE_SSL_CA, 'utf8'), rejectUnauthorized: true }
  : undefined;

export default {
  client: 'mysql2',
  connection: {
    uri: process.env.DATABASE_URL, // mysql://user:pass@host:3306/ibtisama
    timezone: 'Z',                 // JS Date <-> DATETIME as UTC
    ssl,
    enableKeepAlive: true,
    connectTimeout: 10_000,
  },
  pool: {
    min: 0,
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idleTimeoutMillis: 60_000,     // far below MySQL wait_timeout (28800 s): idle sockets are recycled first
    afterCreate(conn, done) {
      conn.query("SET time_zone = '+00:00'", (err) => done(err, conn));
    },
  },
  acquireConnectionTimeout: 10_000,
  migrations: { directory: './migrations', tableName: 'knex_migrations', loadExtensions: ['.js'] },
};
```

Tested: as the migrator user over TLS with CA verification, sessions report `time_zone = '+00:00'` and `Ssl_version = TLSv1.3`.

### 3.3 Environment variables

| Variable | Example | Notes |
|---|---|---|
| `DB_DRIVER` | `mongo` \| `mysql` | Composition-root switch during Phase 3 only (P3-03); removed in P3-06 |
| `DATABASE_URL` | `mysql://ibtisama_app:…@db.internal:3306/ibtisama` | Runtime account. The deploy pipeline uses a **different** URL with the migrator account |
| `DATABASE_SSL_CA` | `/etc/ibtisama/mysql-ca.pem` | CA bundle. If set, TLS with certificate **and hostname** verification is used |
| `DB_POOL_MAX` | `10` | Per process. 2 API instances × 10 + worker 5 + headroom ≤ `MAX_USER_CONNECTIONS 30` ([§9](#9-database-users-and-privileges)) |
| `CLINIC_TZ` | `Asia/Riyadh` | The only place the clinic's zone is defined (see [§14](#14-risks-and-open-questions), open question 2) |

### 3.4 Type mapping rules for repositories

`mysql2` does not return every column as the JSON type the API sends today. The repository DTOs ([§4](#4-api-contract-and-identifiers)) convert explicitly:

| MySQL type | `mysql2` returns | API must send | Evidence the client depends on it |
|---|---|---|---|
| `DECIMAL(10,2)` | string `"150.00"` | number `150` | `apps/web/src/components/cards/ServiceCard.tsx:38` renders `{service.priceEstimate} ر.س` directly, so a string would show "150.00" |
| `BOOLEAN` (`TINYINT(1)`) | `1` / `0` | `true` / `false` | `apps/web/src/app/admin/services/page.tsx:25` |
| `DATETIME` / `DATETIME(3)` | `Date` (UTC, thanks to `timezone: 'Z'`) | ISO string, as today | – |
| `DATE` (`date_of_birth`) | `Date` at UTC midnight | ISO string at UTC midnight, identical to what Mongo returns today | `apps/web/src/lib/api.ts:43` |
| `TIME` (`start_time`) | `"09:00:00"` | `"09:00"` | `workingDays` in `apps/web/src/lib/api.ts:69` |
| `BIGINT` ids | number | **never sent**: only `public_id` leaves the API | – |

### 3.5 Lifecycle

- Create one Knex instance per process in the composition root. Close it with `await knex.destroy()` on `SIGTERM` (OPS-04).
- `/health/ready` runs `SELECT 1` with a 1 s timeout (API-06).
- No query runs inside a request without going through a repository, so this file and the repositories are the only places that know about MySQL.

---

## 4. API contract and identifiers

**Goal: no client-visible change.** The web app uses `_id` in 32 places, and none of it should need editing.

### 4.1 Identifiers

- Each entity table has an internal `id BIGINT UNSIGNED AUTO_INCREMENT` (compact FKs and indexes) and a **`public_id CHAR(24)`** that is the only identifier the API exposes, always under the JSON key `_id`.
- Migrated rows keep their MongoDB ObjectId hex as `public_id`, so **every existing URL, bookmark and email link keeps working**.
- New rows get `crypto.randomBytes(12).toString('hex')`: 24 lowercase hex characters, the same shape as an ObjectId. Existing validators (`/^[0-9a-f]{24}$/`) and the front end's types are unchanged. Unlike ObjectIds, these are not time-ordered, so any list that relied on implicit `_id` order must sort explicitly by `created_at` or `starts_at`. Contract tests pin the order of every list endpoint.

### 4.2 Response mapping

| JSON field (unchanged) | MongoDB source | MySQL source | Conversion in the DTO |
|---|---|---|---|
| `_id` | `_id` | `public_id` | as-is |
| `patient`, `dentist`, `service` on appointments | ObjectId refs, sometimes `populate()`d | FK → join | the same sub-object fields each endpoint populates today; contract tests pin them |
| `date`, `startTime`, `endTime` | strings | `starts_at`, `ends_at` (UTC) | `utcToClinic()` → `'YYYY-MM-DD'`, `'HH:MM'` |
| `roles` | `string[]` | `user_roles` rows | array |
| `workingDays` | embedded array | `dentist_working_hours` | `{ day, startTime, endTime, slotMinutes }` with `'HH:MM'` |
| `services` on dentists | `ObjectId[]` | `dentist_services` | array of service `public_id`s |
| `priceEstimate` | number | `DECIMAL` | `Number()`, plus `currency` (new field, `'SAR'`) |
| `isActive` | boolean | `TINYINT(1)` | `Boolean()` |
| `createdAt`, `updatedAt`, `confirmedAt`, `cancelledAt` | `Date` | `DATETIME(3)` | ISO string |
| `__v` | Mongoose version key | – | dropped; the web app never reads it (0 occurrences) |

`resetToken`/`resetTokenExpiry` disappear from every response (SEC-04). Reset tokens move to `password_reset_tokens`, stored as SHA-256 hashes.

### 4.3 Error mapping

These rules replace the Mongo-specific `11000` branch in `apps/api/src/middlewares/errorHandler.js:3-18`, which today reports any duplicate, even a duplicate service slug, as "appointment already booked" (BUG-12).

| MySQL error | When | HTTP | Body `code` |
|---|---|---|---|
| `ER_DUP_ENTRY` (1062) on `uq_appointments_dentist_active_slot` | Last-line defence in booking | 409 | `slot_unavailable` |
| `ER_DUP_ENTRY` on `uq_users_email` / `uq_services_slug` | Registration / admin edit | 409 | `email_taken` / `slug_taken` |
| `ER_ROW_IS_REFERENCED_2` (1451) | Deleting a service or dentist with appointments | 409 | `in_use` (deactivate instead) |
| `ER_NO_REFERENCED_ROW_2` (1452) | Unknown FK, a validation gap | 422 | `invalid_reference` |
| `ER_CHECK_CONSTRAINT_VIOLATED` (3819) | Range violation that slipped past Joi | 422 | `invalid_value` |
| `ER_LOCK_WAIT_TIMEOUT` (1205), `ER_LOCK_DEADLOCK` (1213) | Contention | 503 + `Retry-After: 1` | `busy` |

### 4.4 Search

`GET /services?q=` and staff patient search become `LIKE CONCAT('%', ?, '%')` with `%`, `_` and `\` escaped. This also closes SEC-10, the regex injection and ReDoS. Measured behaviour of `utf8mb4_0900_ai_ci` on Arabic:

| Comparison | Equal? |
|---|---|
| With and without tashkeel: `مُحَمَّد` = `محمد` | **yes** |
| Upper/lower case (Latin) | **yes** |
| Hamza forms: `أحمد` = `احمد` | no |
| Taa marbuta: `عيادة` = `عياده` | no |
| Alef maqsura: `مستشفى` = `مستشفي` | no |

This already matches more than today's case-insensitive regex, which ignores nothing Arabic-specific, so there is **no regression**. If staff want hamza, taa marbuta and alef maqsura variants to match, add a `search_name` column normalised by a small helper (أ/إ/آ→ا, ة→ه, ى→ي, remove tashkeel and tatweel) and search that. This is optional and listed in [§14](#14-risks-and-open-questions).

---

## 5. Target schema DDL

Ten tables: the five Mongo collections (with embedded arrays normalised into their own tables) plus the Phase 1 token tables. This file is both the documentation and the baseline migration's SQL (`apps/api/migrations/sql/20261210000000_baseline.up.sql`).

```sql
-- Baseline schema for Ibtisama Clinic on MySQL 8.0+ (InnoDB, utf8mb4, UTC).
-- Mirrors the Mongoose models in apps/api/src/models as of Phase 2, plus the
-- token tables introduced in Phase 1. All DATETIME values are UTC.

CREATE TABLE users (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id      CHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  full_name      VARCHAR(120) NOT NULL,
  email          VARCHAR(254) COLLATE utf8mb4_0900_as_ci NOT NULL,
  phone          VARCHAR(32)  NOT NULL,
  password_hash  VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  date_of_birth  DATE NULL,
  medical_notes  TEXT NULL,
  token_version  INT UNSIGNED NOT NULL DEFAULT 0,
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_public_id (public_id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE user_roles (
  user_id BIGINT UNSIGNED NOT NULL,
  role    ENUM('patient','receptionist','admin') NOT NULL,
  PRIMARY KEY (user_id, role),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE password_reset_tokens (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  token_hash  CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at  DATETIME NOT NULL,
  used_at     DATETIME NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_prt_token_hash (token_hash),
  KEY idx_prt_user (user_id),
  CONSTRAINT fk_prt_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE refresh_tokens (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NOT NULL,
  family_id    CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  token_hash   CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at   DATETIME NOT NULL,
  revoked_at   DATETIME NULL,
  replaced_by  BIGINT UNSIGNED NULL,
  user_agent   VARCHAR(255) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_rt_token_hash (token_hash),
  KEY idx_rt_user (user_id),
  KEY idx_rt_family (family_id),
  CONSTRAINT fk_rt_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE services (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id         CHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name              VARCHAR(120) NOT NULL,
  slug              VARCHAR(120) NOT NULL,
  description       TEXT NOT NULL,
  duration_minutes  SMALLINT UNSIGNED NOT NULL,
  price_estimate    DECIMAL(10,2) NOT NULL,
  currency          CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'SAR',
  icon              VARCHAR(64) NOT NULL DEFAULT 'Stethoscope',
  category          ENUM('preventive','restorative','surgical','cosmetic','orthodontic','pediatric') NOT NULL,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_services_public_id (public_id),
  UNIQUE KEY uq_services_slug (slug),
  CONSTRAINT chk_services_duration CHECK (duration_minutes BETWEEN 15 AND 480),
  CONSTRAINT chk_services_price CHECK (price_estimate >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE dentists (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id         CHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  full_name         VARCHAR(120) NOT NULL,
  specialty         VARCHAR(120) NOT NULL,
  bio               TEXT NOT NULL,
  avatar_url        VARCHAR(2048) NOT NULL DEFAULT '',
  years_experience  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  rating            DECIMAL(3,2) NOT NULL DEFAULT 4.50,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_dentists_public_id (public_id),
  CONSTRAINT chk_dentists_rating CHECK (rating BETWEEN 0 AND 5),
  CONSTRAINT chk_dentists_years CHECK (years_experience <= 70)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE dentist_services (
  dentist_id BIGINT UNSIGNED NOT NULL,
  service_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (dentist_id, service_id),
  KEY idx_dentist_services_service (service_id),
  CONSTRAINT fk_ds_dentist FOREIGN KEY (dentist_id) REFERENCES dentists (id) ON DELETE CASCADE,
  CONSTRAINT fk_ds_service FOREIGN KEY (service_id) REFERENCES services (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE dentist_working_hours (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  dentist_id    BIGINT UNSIGNED NOT NULL,
  day_of_week   TINYINT UNSIGNED NOT NULL,
  start_time    TIME NOT NULL,
  end_time      TIME NOT NULL,
  slot_minutes  SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dwh_dentist_day_start (dentist_id, day_of_week, start_time),
  CONSTRAINT fk_dwh_dentist FOREIGN KEY (dentist_id) REFERENCES dentists (id) ON DELETE CASCADE,
  CONSTRAINT chk_dwh_day CHECK (day_of_week BETWEEN 0 AND 6),
  CONSTRAINT chk_dwh_range CHECK (end_time > start_time),
  CONSTRAINT chk_dwh_slot CHECK (slot_minutes BETWEEN 5 AND 240)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE appointments (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id            CHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  patient_id           BIGINT UNSIGNED NOT NULL,
  dentist_id           BIGINT UNSIGNED NOT NULL,
  service_id           BIGINT UNSIGNED NOT NULL,
  starts_at            DATETIME NOT NULL,
  ends_at              DATETIME NOT NULL,
  status               ENUM('pending','confirmed','completed','cancelled','no_show') NOT NULL DEFAULT 'pending',
  notes                TEXT NULL,
  admin_notes          TEXT NULL,
  cancellation_reason  VARCHAR(500) NULL,
  confirmed_at         DATETIME(3) NULL,
  cancelled_at         DATETIME(3) NULL,
  created_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  -- NULL for cancelled rows, so a cancelled appointment never blocks its slot (fixes BUG-01).
  active_slot_starts_at DATETIME GENERATED ALWAYS AS (IF(status = 'cancelled', NULL, starts_at)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_appointments_public_id (public_id),
  UNIQUE KEY uq_appointments_dentist_active_slot (dentist_id, active_slot_starts_at),
  KEY idx_appointments_patient_starts (patient_id, starts_at),
  KEY idx_appointments_starts_status (starts_at, status),
  KEY idx_appointments_service (service_id),
  CONSTRAINT fk_appointments_patient FOREIGN KEY (patient_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_appointments_dentist FOREIGN KEY (dentist_id) REFERENCES dentists (id) ON DELETE RESTRICT,
  CONSTRAINT fk_appointments_service FOREIGN KEY (service_id) REFERENCES services (id) ON DELETE RESTRICT,
  CONSTRAINT chk_appointments_range CHECK (ends_at > starts_at),
  CONSTRAINT chk_appointments_max_len CHECK (ends_at <= starts_at + INTERVAL 8 HOUR)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE blocked_slots (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id   CHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dentist_id  BIGINT UNSIGNED NOT NULL,
  starts_at   DATETIME NOT NULL,
  ends_at     DATETIME NOT NULL,
  reason      VARCHAR(255) NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_blocked_slots_public_id (public_id),
  KEY idx_blocked_slots_dentist_starts (dentist_id, starts_at),
  CONSTRAINT fk_blocked_slots_dentist FOREIGN KEY (dentist_id) REFERENCES dentists (id) ON DELETE CASCADE,
  CONSTRAINT chk_blocked_slots_range CHECK (ends_at > starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
```

### 5.1 Mapping from the Mongoose models

| MongoDB (model:line) | MySQL | Notes |
|---|---|---|
| `users` (`models/User.js`) | `users` | `email` uses `utf8mb4_0900_as_ci`: case-insensitive like the Mongoose `lowercase` setter, but `josé@` ≠ `jose@` (tested) |
| `User.roles: [String]` (`:9-13`) | `user_roles (user_id, role ENUM)` | Composite PK prevents duplicate roles |
| `User.medicalNotes` (`:15`) | `users.medical_notes TEXT` | Becomes ciphertext in P4-08 (field-level encryption). The staff-only clinical notes split (BUG-07, P0-08) lands before this migration |
| `User.resetToken` / `resetTokenExpiry` (`:16-17`) | `password_reset_tokens` (SHA-256 hash, single use) | Not migrated: outstanding reset links stop working at cut-over ([§12](#12-cut-over-runbook)) |
| – | `refresh_tokens` | Phase 1 session work (SEC-02, SEC-06); `users.token_version` revokes all sessions at once |
| `services` (`models/Service.js`) | `services` | `DECIMAL(10,2)` money + `currency` (DB-06); `CHECK` duration 15–480 |
| `dentists` (`models/Dentist.js`) | `dentists` | `rating DECIMAL(3,2) CHECK 0–5` |
| `Dentist.workingDays[]` (`:3-11`, `:22`) | `dentist_working_hours` | `CHECK slot_minutes 5–240` (SEC-09: `slotMinutes = 0` hung the server); `UNIQUE (dentist, day, start)` |
| `Dentist.services[]` (`:23`) | `dentist_services` | `ON DELETE RESTRICT` on the service: retire services with `is_active = 0` |
| `appointments` (`models/Appointment.js`) | `appointments` | `date` + `startTime`/`endTime` strings → UTC `starts_at`/`ends_at` (DB-02); FKs `RESTRICT` (DB-03) |
| unique `{dentist, date, startTime}` (`:25`) | `UNIQUE (dentist_id, active_slot_starts_at)` | The generated column is `NULL` for cancelled rows, so cancelling frees the slot (BUG-01, tested) |
| `blockedslots` (`models/BlockedSlot.js`) | `blocked_slots` | Same UTC conversion |

### 5.2 Type decisions

- **`DATETIME`, not `TIMESTAMP`**: no 2038 limit and no silent conversion by the session time zone. UTC is guaranteed by `default_time_zone`, the pool's `SET time_zone = '+00:00'`, and `mysql2`'s `timezone: 'Z'`.
- **`DATETIME(3)` for audit timestamps**, plain `DATETIME` for appointment times (minute precision, which keeps the unique key exact).
- **`CHAR(24) CHARACTER SET ascii COLLATE ascii_bin`** for `public_id` and **`CHAR(64) ascii_bin`** for token hashes: one byte per character and exact (case-sensitive) matching.
- **`ENUM`** for closed sets (status, category, role). Adding a value is an `ALGORITHM=INSTANT` change when appended at the end.
- **`CHECK (ends_at <= starts_at + INTERVAL 8 HOUR)`** bounds appointment length. It is what makes the overlap query in [§6.3](#63-concurrency-control-for-bookings) a bounded index range.

---

## 6. Indexes, query plans and concurrency

### 6.1 Index inventory

Every index exists because a specific query needs it (DB-05):

| Index | Serves |
|---|---|
| `appointments UNIQUE (dentist_id, active_slot_starts_at)` | Availability and overlap check for one dentist and day; blocks duplicate active starts |
| `appointments (patient_id, starts_at)` | "My appointments", newest first, no sort |
| `appointments (starts_at, status)` | Admin day list, dashboard counts, reports (covering for id/status lists) |
| `appointments (service_id)` | FK checks; "appointments for service X" |
| `users UNIQUE (email)`, `services UNIQUE (slug)`, `UNIQUE (public_id)` on each entity | Lookups by natural or public key |
| `dentist_services (service_id)`, `blocked_slots (dentist_id, starts_at)`, token-table FKs | FK checks and per-dentist lookups |

Deliberately **not** indexed: `status` alone (5 values), `(patient_id, status)`, `(dentist_id, starts_at)` (redundant with the unique key), and anything on `services`/`dentists` beyond keys (tens of rows).

### 6.2 Query plans (`EXPLAIN ANALYZE`)

Dataset: 60,004 appointments (2025–2030), 4 dentists, 2,001 patients, MySQL 8.0.46. "Without" uses `IGNORE INDEX (…)` on the same data. Timings vary by a few milliseconds between runs; the row counts do not.

| # | Query | With the index | Without |
|---|---|---|---|
| Q1 | Overlap check for one dentist-day | Index range scan on `uq_appointments_dentist_active_slot`: **16 rows, 0.12 ms** | Table scan: 60,004 rows, 22 ms |
| Q2 | Patient's last 20 appointments | Reverse index lookup on `idx_appointments_patient_starts`: **20 rows, 0.17 ms** | 39,461 rows, 71 ms |
| Q3 | Admin list for one day, not cancelled, by time | **Covering** range scan on `idx_appointments_starts_status`: 64 rows, 0.09 ms | Table scan + sort, 15 ms |
| Q4 | Dashboard: top services over 7 days | Range scan: **1.0 ms** | Table scan + aggregate, 67 ms |

```sql
-- Q1 (the booking overlap check; the 8-hour lower bound comes from chk_appointments_max_len)
SELECT starts_at, ends_at FROM appointments
 WHERE dentist_id = 2
   AND active_slot_starts_at > '2026-03-10 00:00' - INTERVAL 8 HOUR
   AND active_slot_starts_at < '2026-03-11 00:00'
   AND ends_at > '2026-03-10 00:00';
-- Q2
SELECT id, starts_at, status FROM appointments WHERE patient_id = ? ORDER BY starts_at DESC LIMIT 20;
-- Q3
SELECT id FROM appointments
 WHERE starts_at >= '2026-03-10 00:00' AND starts_at < '2026-03-11 00:00' AND status <> 'cancelled'
 ORDER BY starts_at;
-- Q4
SELECT service_id, COUNT(*) c FROM appointments
 WHERE starts_at >= '2026-03-03' AND starts_at < '2026-03-10' AND status <> 'cancelled'
 GROUP BY service_id ORDER BY c DESC LIMIT 5;
```

### 6.3 Concurrency control for bookings

**The problem (BUG-02).** Today the API checks availability and then inserts, with nothing in between to stop a concurrent request. Two overlapping bookings for the same dentist both succeeded in the audit. A unique key alone cannot help, because overlapping appointments usually have **different** start times.

**The design.** Inside one short transaction:

1. **Lock the dentist row** (`SELECT … FOR UPDATE`), so bookings for the same dentist run one at a time and bookings for different dentists never wait on each other.
2. **Check overlap** against active appointments and blocked periods.
3. **Insert**, keeping `UNIQUE (dentist_id, active_slot_starts_at)` as a last line of defence.
4. **Run the transaction at READ COMMITTED.**

Why step 4 is mandatory: InnoDB's REPEATABLE READ takes its snapshot at the **first plain read** in a transaction, not at `BEGIN` and not at the lock. If any plain read (even an innocent service lookup) runs before the lock, the overlap check later reads that old snapshot and cannot see a booking that another request committed while this one waited. READ COMMITTED takes a fresh snapshot per statement, so the order of reads no longer matters. Requiring it removes a trap that a future, harmless-looking refactor would otherwise fall into.

**Test results** (all on the proposed schema):

| Test | Isolation | Plain read before the lock? | Outcome |
|---|---|---|---|
| Two `mysql` sessions, overlapping bookings for one dentist, **no lock** | default | – | both inserted (race reproduced) |
| Two sessions, 07:00–08:00 and 07:30–08:00, with `SELECT … FOR UPDATE` on the dentist | REPEATABLE READ | no | second sees the conflict, inserts 0 ✔ |
| Same | REPEATABLE READ | **yes** | **second sees 0 conflicts and inserts: double booking** ✘ |
| Same | READ COMMITTED | yes | second sees the conflict, inserts 0 ✔ |
| Knex, 20 concurrent overlapping requests (5 different start times) | REPEATABLE READ | no | 1 created, 19 conflict ✔ |
| Knex, same | REPEATABLE READ | **yes** | **5 created** (one per distinct start; the unique key caught only the 15 exact duplicates) ✘ |
| Knex, same | READ COMMITTED | yes | 1 created, 19 conflict ✔ |
| **The repository function below**, 20 concurrent overlapping requests, as the DML-only app user over TLS | READ COMMITTED | – | **1 created, 19 `slot_unavailable`** ✔ |
| Same function: a booking that starts exactly when another ends | | | created ✔ |
| Same function: inside a blocked period | | | `slot_unavailable` ✔ |
| Same function: the slot of a booking that was then cancelled | | | created ✔ (BUG-01 fixed) |
| Same function: unknown dentist | | | `dentist_not_found` ✔ |

**Repository function (tested):**

```js
// apps/api/src/repositories/mysql/appointments.js (excerpt)
import crypto from 'node:crypto';

const MAX_APPOINTMENT_MS = 8 * 60 * 60 * 1000; // same bound as chk_appointments_max_len

export class BookingError extends Error {
  constructor(code) { super(code); this.code = code; } // service layer maps: *_not_found -> 404, slot_unavailable -> 409
}

/** 24 lowercase hex chars: the same shape as a MongoDB ObjectId, so clients and validators are unchanged. */
export const newPublicId = () => crypto.randomBytes(12).toString('hex');

/**
 * Inserts an appointment if the dentist is free. Safe under concurrency because:
 *  1. the dentist row is locked FOR UPDATE, so bookings for one dentist run one at a time;
 *  2. the transaction runs at READ COMMITTED, so each statement reads the latest committed data and the
 *     overlap check sees bookings committed while this one waited for the lock (under REPEATABLE READ a
 *     plain read placed before the lock would freeze an older snapshot; see §6.3);
 *  3. UNIQUE (dentist_id, active_slot_starts_at) is a last line of defence for identical start times.
 */
export async function bookAppointment(knex, { patientId, dentistId, serviceId, startsAt, endsAt, status, notes = null }) {
  try {
    return await knex.transaction(async (trx) => {
      const dentist = await trx('dentists').where({ id: dentistId, is_active: true }).forUpdate().first('id');
      if (!dentist) throw new BookingError('dentist_not_found');

      const clash = await trx('appointments')
        .where('dentist_id', dentistId)
        // Bounded range on the unique key: an overlapping appointment must start within 8 h before endsAt.
        .andWhere('active_slot_starts_at', '>', new Date(startsAt.getTime() - MAX_APPOINTMENT_MS))
        .andWhere('active_slot_starts_at', '<', endsAt)
        .andWhere('ends_at', '>', startsAt)
        .first('id');
      const blocked = await trx('blocked_slots')
        .where('dentist_id', dentistId)
        .andWhere('starts_at', '<', endsAt)
        .andWhere('ends_at', '>', startsAt)
        .first('id');
      if (clash || blocked) throw new BookingError('slot_unavailable');

      const publicId = newPublicId();
      const [id] = await trx('appointments').insert({
        public_id: publicId, patient_id: patientId, dentist_id: dentistId, service_id: serviceId,
        starts_at: startsAt, ends_at: endsAt, status, notes,
      });
      return { id, publicId };
    }, { isolationLevel: 'read committed' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' && /uq_appointments_dentist_active_slot/.test(err.sqlMessage)) {
      throw new BookingError('slot_unavailable');
    }
    throw err;
  }
}
```

Rules for every write path that touches a dentist's schedule:
- The same lock applies to **staff bookings** (`createAdminAppointment`, BUG-15), **rescheduling**, **confirming** (a cancelled-then-confirmed appointment must not overlap, BUG-05) and **creating blocked periods** (check existing appointments first).
- **Nothing slow runs inside the transaction.** Emails are queued after commit (BUG-04, P4-06). Lock hold time is a few milliseconds, so the default `innodb_lock_wait_timeout` of 50 s is never approached. A timeout or deadlock maps to `503 busy` ([§4.3](#43-error-mapping)).
- The CI race test runs both the normal and the "plain read before the lock" variants (go criterion 2 in [§1.3](#13-go-criteria-all-must-hold-before-the-cut-over-in-p3-05)).

---

## 7. Schema migrations with Knex

### 7.1 Baseline migration (tested)

`apps/api/migrations/20261210000000_baseline.js` runs the DDL from [§5](#5-target-schema-ddl):

```js
// Baseline: creates the schema that mirrors the Mongoose models (see docs/MYSQL_MIGRATION.md §5).
// MySQL DDL auto-commits, so this migration cannot run in a transaction. If a statement fails,
// up() drops the tables it created in this run (and only those) before rethrowing: Knex records
// a migration only after it succeeds, so `knex migrate:rollback` would never clean up a
// half-applied baseline.
import { readFile } from 'node:fs/promises';

export const config = { transaction: false };

const TABLES_IN_DROP_ORDER = [
  'blocked_slots', 'appointments', 'dentist_working_hours', 'dentist_services', 'dentists',
  'services', 'refresh_tokens', 'password_reset_tokens', 'user_roles', 'users',
];

export async function up(knex) {
  const sql = await readFile(new URL('./sql/20261210000000_baseline.up.sql', import.meta.url), 'utf8');
  const statements = sql
    .split(/;\s*$/m)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
  const created = [];
  try {
    for (const statement of statements) {
      await knex.raw(statement);
      const table = statement.match(/^CREATE TABLE `?(\w+)`?/i)?.[1];
      if (table) created.push(table);
    }
  } catch (err) {
    for (const table of created.reverse()) await knex.schema.dropTableIfExists(table);
    throw err;
  }
}

export async function down(knex) {
  for (const table of TABLES_IN_DROP_ORDER) await knex.schema.dropTableIfExists(table);
}
```

| Test | Result |
|---|---|
| `migrate:latest` → `migrate:status` → `migrate:rollback` → `migrate:latest`, as the migrator user over TLS | Clean: 10 tables after `latest`, 0 after `rollback`, 10 again; all InnoDB, `utf8mb4_0900_ai_ci` |
| Failure part-way: a `blocked_slots` table already exists, so the last `CREATE` fails | The 9 tables created in that run were dropped, the pre-existing table was left alone, and nothing was recorded in `knex_migrations` |

### 7.2 Conventions for later migrations

- **Forward-only in production.** `down` exists for development and CI. In production, fix forward with a new migration.
- **Expand → migrate → contract** for anything an old app version still reads: add the new column, deploy code that writes both, backfill, switch reads, then drop the old column in a later release.
- **Online DDL:** add columns with `ALGORITHM=INSTANT` and indexes with `ALGORITHM=INPLACE, LOCK=NONE`. Name the algorithm explicitly so MySQL fails instead of silently copying the table.
- **Who runs them:** the deploy pipeline, as `ibtisama_migrator`, **before** the new app version starts. `knex_migrations_lock` prevents two pipelines from migrating at once. The runtime account cannot run DDL ([§9](#9-database-users-and-privileges)).
- One migration per change; file name prefix `YYYYMMDDHHMMSS`; SQL-heavy migrations keep their SQL in `migrations/sql/` as above.

---

## 8. Data migration script

`apps/api/scripts/migrate-mongo-to-mysql.js` is a one-off tool used in P3-04 (dry runs) and P3-05 (cut-over).

### 8.1 How it works

1. **Extract**: read all five collections with the official `mongodb` driver. It is already installed as a dependency of Mongoose, so no new package is needed for this step.
2. **Validate and transform** in memory. Problems are classified as **blocking** (nothing is written), **warning** (loaded, needs a human decision) or **skipped** (excluded and reported).
3. `--validate-only` stops here. **MySQL is not touched**, so this mode can run against production at any time.
4. **Load** in one transaction, in FK order, in batches of 1,000 rows. It refuses to run if the target already has users.
5. **Verify inside the same transaction**:
   - row counts per table;
   - a **SHA-256 checksum per table**, computed over canonical lines (`public_id|email|password_hash|…`) built from the source and re-read from MySQL;
   - an `AUTO_INCREMENT` sanity check.
6. **Commit** only with `--commit` and only if every check passed. Otherwise it rolls back. A JSON report is always written.

### 8.2 Pre-flight checks

| Check | Class | Why |
|---|---|---|
| Missing required field; value longer than its column | blocking | Would fail or truncate in strict mode |
| Duplicate email after trim + lowercase | blocking | `uq_users_email`; a human must merge the accounts |
| Duplicate slug; duration outside 15–480; negative price; unknown category | blocking | Schema constraints |
| Dentist rating outside 0–5 or experience outside 0–70 | blocking | Schema constraints |
| Appointment with missing patient/dentist/service (DB-03 orphans) | blocking, or skipped with `--skip-orphans` | FK; the UI already crashes on these |
| Invalid calendar date or time (`2027-02-30`, `9:00`), end ≤ start, unknown status | blocking | Cannot be converted to an instant |
| Two **active** appointments with the same dentist and start | blocking | `uq_appointments_dentist_active_slot` |
| Overlapping active appointments for one dentist (BUG-02 victims) | warning | Legal for the schema; the clinic decides whom to call |
| Non-cancelled status but `cancelledAt` set (BUG-05) | warning | State changed after cancellation |
| Unknown or duplicate roles; user with no valid role | warning | Dropped / defaulted to `patient` |
| Second working-hours entry for the same weekday | warning | The API only ever used the first (`Array.find`), so behaviour is unchanged |
| Working day with invalid times or `slotMinutes` outside 5–240 (SEC-09) | warning | Dropped; that day shows no availability until staff fix it |
| Dentist linked to a missing service; rating with more than 2 decimals | warning | Link dropped; rating rounded |
| Blocked slot with missing dentist or invalid times | skipped | Staff can recreate it |

### 8.3 Transformation rules

- `_id` → `public_id`. References are resolved to the new `BIGINT` ids by reading back `(id, public_id)` after each parent table loads.
- `email` → trimmed and lowercased; `slug` → lowercased.
- `dateOfBirth` (a `Date`) → `DATE` using its UTC calendar day, which is how the profile form stores it.
- `date` + `startTime`/`endTime` → UTC `DATETIME` through `clinicLocalToUtc` ([§8.4](#84-clinic-time--utc)).
- Missing `createdAt`/`updatedAt` → now. Missing `status` → `pending`. Missing `isActive` → true.
- Not migrated: `__v`, `resetToken`, `resetTokenExpiry`.

### 8.4 Clinic time → UTC

```js
// Clinic wall-clock date + time ('2026-12-13', '09:00') -> UTC Date, with no dependency.
// One Intl.DateTimeFormat for the whole run, then two passes so DST transitions resolve correctly.
function clinicLocalToUtc(date, time) {
  const [y, mo, d] = date.split('-').map(Number);
  const naive = Date.UTC(y, mo - 1, d, Number(time.slice(0, 2)), Number(time.slice(3, 5)));
  const first = naive - tzOffsetMs(naive);
  return new Date(naive - tzOffsetMs(first));
}
```

The same function belongs in `apps/api/src/utils/clinicTime.js` (P2), which also fixes BUG-03 and BUG-11. Verified conversions:

| Zone | Wall clock | UTC | Note |
|---|---|---|---|
| Asia/Riyadh | 2026-12-13 09:00 | 06:00Z | UTC+3, no DST: the clinic's case |
| Europe/Berlin | 2026-03-29 01:30 | 00:30Z | before the spring-forward gap |
| Europe/Berlin | 2026-03-29 03:30 | 01:30Z | after the gap |
| Europe/Berlin | 2026-10-25 02:30 | 01:30Z | ambiguous hour → the later (standard-time) instant |
| Europe/Berlin | 2026-07-01 12:00 | 10:00Z | summer time |

### 8.5 Results

| Run | Source | Result |
|---|---|---|
| `--validate-only` | The audit database (the API's seed + the audit's reproductions) | 0 blocking, **4 warnings**, exactly the corruption the audit created: two overlap pairs (the BUG-02 race at 10:00/10:30; a cancelled appointment re-confirmed on top of another, BUG-05) and two "status changed after cancellation" records (BUG-05) |
| Dry run, twice | same | Passed and rolled back; 0 rows left in MySQL |
| `--commit` | same | users 4, user_roles 4, services 8, dentists 4, dentist_services 12, dentist_working_hours 20, appointments 10. **Checksums match on all 6 checked tables.** Spot check: Mongo `2026-12-10 09:00` → MySQL `06:00:00` UTC |
| `--commit` again | same | **Refused**: "Target database is not empty"; rolled back |
| `--validate-only` | A bad-data set with 14 planted problems | **6 blocking** (duplicate email by case and whitespace, duplicate slug by case, 10-minute service, two active bookings at the same start, orphan patient, `2027-02-30 9:00`), **7 warnings**, 1 skipped (orphan blocked slot). Exit code 1, nothing written |
| `--validate-only --skip-orphans` | same | Orphan appointment moved from blocking to skipped (5 blocking, 2 skipped) |
| Scale: `--validate-only` / dry run / `--commit` | 20,000 patients, 10 dentists, 100,000 appointments | **3.3 s / 10.9 s / 6.9 s**, peak memory 505 MB; checksums match on all tables |

Defects the dry runs caught in the script itself before this document was finished (all fixed above):
1. The appointments checksum query selected four columns named `public_id`, and `mysql2` collapsed them into one object key. The checksum mismatch stopped the run and rolled back, so verification caught a bug in verification. Rows are now read as arrays.
2. The `AUTO_INCREMENT` check assumed every table's key is `id`; Knex's lock table uses `index`.
3. `information_schema` reports `AUTO_INCREMENT = NULL` for a table that has never held a row.
4. Validation took 80 s at 100k appointments, because of quadratic array copying and building a new `Intl.DateTimeFormat` per conversion. It now takes 3.3 s.

> Operational notes: the script holds the data set in memory (≈ 0.5 GB per 100k appointments), which is ample for a clinic. Dry runs consume `AUTO_INCREMENT` values (InnoDB never rolls counters back), so the real run in [§12](#12-cut-over-runbook) starts from a freshly created schema. Internal id gaps are harmless anyway, because ids are never exposed.

### 8.6 Size reference

After loading 20,000 patients and 100,000 appointments: `appointments` 31 MB and `users` 7.5 MB including indexes. A logical dump is 22 MB raw, 1.8 MB compressed.

### 8.7 Code (tested)

```js
#!/usr/bin/env node
/**
 * One-off data migration: MongoDB (Mongoose models) -> MySQL 8 (baseline schema).
 *
 *   node scripts/migrate-mongo-to-mysql.js            # dry run: validate, load, verify, ROLLBACK
 *   node scripts/migrate-mongo-to-mysql.js --commit   # same, but COMMIT when verification passes
 *   node scripts/migrate-mongo-to-mysql.js --validate-only  # pre-flight checks only; MySQL is not touched
 *   options: --skip-orphans   skip (and report) appointments whose patient/dentist/service is missing
 *            --report=path    where to write the JSON report (default migration-report.json)
 *
 * Env: MONGODB_URI (source), DATABASE_URL (target, migration user; not needed with --validate-only),
 *      DATABASE_SSL_CA (CA bundle; TLS with server verification), CLINIC_TZ (default Asia/Riyadh).
 * Requires the baseline schema to exist and be empty (npx knex migrate:latest).
 */
import { MongoClient } from 'mongodb';
import crypto from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const COMMIT = argv.includes('--commit');
const VALIDATE_ONLY = argv.includes('--validate-only');
const SKIP_ORPHANS = argv.includes('--skip-orphans');
const REPORT_PATH = argv.find((a) => a.startsWith('--report='))?.slice(9) ?? 'migration-report.json';
const CLINIC_TZ = process.env.CLINIC_TZ ?? 'Asia/Riyadh';
const { MONGODB_URI, DATABASE_URL } = process.env;
if (!MONGODB_URI || (!DATABASE_URL && !VALIDATE_ONLY)) {
  console.error('MONGODB_URI and DATABASE_URL are required (DATABASE_URL is optional with --validate-only)');
  process.exit(2);
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ROLES = new Set(['patient', 'receptionist', 'admin']);
const STATUSES = new Set(['pending', 'confirmed', 'completed', 'cancelled', 'no_show']);
const CATEGORIES = new Set(['preventive', 'restorative', 'surgical', 'cosmetic', 'orthodontic', 'pediatric']);
const BATCH = 1000;

const report = {
  startedAt: new Date().toISOString(),
  mode: VALIDATE_ONLY ? 'validate-only' : COMMIT ? 'commit' : 'dry-run',
  clinicTimeZone: CLINIC_TZ,
  blocking: [],
  warnings: [],
  skipped: [],
  counts: {},
  checksums: {},
};
const block = (table, id, issue) => report.blocking.push({ table, id: String(id), issue });
const warn = (table, id, issue) => report.warnings.push({ table, id: String(id), issue });
const skip = (table, id, issue) => report.skipped.push({ table, id: String(id), issue });

// ---------------------------------------------------------------- helpers
const hex = (oid) => (oid == null ? null : oid.toHexString ? oid.toHexString() : String(oid));
const isDate = (s) => typeof s === 'string' && DATE_RE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const isTime = (s) => typeof s === 'string' && TIME_RE.test(s);
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const tooLong = (table, id, field, value, max) => {
  if (value != null && String(value).length > max) {
    block(table, id, `${field} longer than ${max} chars`);
    return true;
  }
  return false;
};

// One formatter for the whole run: constructing Intl.DateTimeFormat per call dominated the runtime.
const clinicFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CLINIC_TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});
function tzOffsetMs(utcMs) {
  const p = Object.fromEntries(clinicFormatter.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}

/** Clinic wall-clock date + time ('2026-12-13', '09:00') -> UTC Date. */
function clinicLocalToUtc(date, time) {
  const [y, mo, d] = date.split('-').map(Number);
  const naive = Date.UTC(y, mo - 1, d, Number(time.slice(0, 2)), Number(time.slice(3, 5)));
  const first = naive - tzOffsetMs(naive);
  return new Date(naive - tzOffsetMs(first)); // second pass handles DST edges
}

const sha256 = (lines) => crypto.createHash('sha256').update(lines.sort().join('\n')).digest('hex');
const iso = (d) => (d == null ? '' : new Date(d).toISOString());

// ---------------------------------------------------------------- extract
const mongo = new MongoClient(MONGODB_URI);
await mongo.connect();
const mdb = mongo.db();
const [users, services, dentists, appointments, blockedSlots] = await Promise.all(
  ['users', 'services', 'dentists', 'appointments', 'blockedslots'].map((c) => mdb.collection(c).find().toArray()),
);
report.counts.source = {
  users: users.length, services: services.length, dentists: dentists.length,
  appointments: appointments.length, blockedslots: blockedSlots.length,
};

// ---------------------------------------------------------------- transform + validate
const userRows = [];
const roleRows = [];
const emails = new Map();
for (const u of users) {
  const id = hex(u._id);
  const email = String(u.email ?? '').trim().toLowerCase();
  if (!u.fullName || !email || !u.phone || !u.password) { block('users', id, 'missing required field'); continue; }
  if (emails.has(email)) { block('users', id, `duplicate email, also used by ${emails.get(email)}`); continue; }
  emails.set(email, id);
  if ([tooLong('users', id, 'fullName', u.fullName, 120), tooLong('users', id, 'email', email, 254),
       tooLong('users', id, 'phone', u.phone, 32)].some(Boolean)) continue;
  const raw = Array.isArray(u.roles) ? u.roles : [];
  let roles = [...new Set(raw.filter((r) => ROLES.has(r)))];
  if (roles.length !== raw.length) warn('users', id, `dropped unknown/duplicate roles ${JSON.stringify(raw)}`);
  if (!roles.length) { roles = ['patient']; warn('users', id, 'no valid role; defaulted to patient'); }
  userRows.push({
    public_id: id,
    full_name: u.fullName.trim(),
    email,
    phone: String(u.phone).trim(),
    password_hash: u.password,
    date_of_birth: u.dateOfBirth ? new Date(u.dateOfBirth).toISOString().slice(0, 10) : null,
    medical_notes: u.medicalNotes ?? null,
    created_at: u.createdAt ?? new Date(),
    updated_at: u.updatedAt ?? u.createdAt ?? new Date(),
  });
  for (const role of roles) roleRows.push({ user: id, role });
}
const userIdsOk = new Set(userRows.map((r) => r.public_id));

const serviceRows = [];
const slugs = new Map();
for (const s of services) {
  const id = hex(s._id);
  const slug = String(s.slug ?? '').trim().toLowerCase();
  if (!s.name || !slug || !s.description) { block('services', id, 'missing required field'); continue; }
  if (slugs.has(slug)) { block('services', id, `duplicate slug "${slug}", also used by ${slugs.get(slug)}`); continue; }
  slugs.set(slug, id);
  if (!(s.durationMinutes >= 15 && s.durationMinutes <= 480)) { block('services', id, `durationMinutes ${s.durationMinutes} outside 15..480`); continue; }
  if (!(s.priceEstimate >= 0)) { block('services', id, `priceEstimate ${s.priceEstimate} < 0`); continue; }
  if (!CATEGORIES.has(s.category)) { block('services', id, `unknown category ${s.category}`); continue; }
  if ([tooLong('services', id, 'name', s.name, 120), tooLong('services', id, 'slug', slug, 120),
       tooLong('services', id, 'icon', s.icon, 64)].some(Boolean)) continue;
  serviceRows.push({
    public_id: id, name: s.name.trim(), slug, description: s.description,
    duration_minutes: s.durationMinutes, price_estimate: s.priceEstimate,
    icon: s.icon ?? 'Stethoscope', category: s.category, is_active: s.isActive !== false,
    created_at: s.createdAt ?? new Date(), updated_at: s.updatedAt ?? s.createdAt ?? new Date(),
  });
}
const serviceById = new Map(serviceRows.map((r) => [r.public_id, r]));

const dentistRows = [];
const dentistServiceRows = [];
const hoursRows = [];
for (const d of dentists) {
  const id = hex(d._id);
  if (!d.fullName || !d.specialty || !d.bio) { block('dentists', id, 'missing required field'); continue; }
  const rating = d.rating ?? 4.5;
  if (!(rating >= 0 && rating <= 5)) { block('dentists', id, `rating ${rating} outside 0..5`); continue; }
  if (!(Number(d.yearsExperience ?? 0) >= 0 && Number(d.yearsExperience ?? 0) <= 70)) { block('dentists', id, 'yearsExperience outside 0..70'); continue; }
  if ([tooLong('dentists', id, 'fullName', d.fullName, 120), tooLong('dentists', id, 'specialty', d.specialty, 120),
       tooLong('dentists', id, 'avatarUrl', d.avatarUrl, 2048)].some(Boolean)) continue;
  if (Number(rating.toFixed(2)) !== rating) warn('dentists', id, `rating ${rating} rounded to 2 decimals`);
  dentistRows.push({
    public_id: id, full_name: d.fullName.trim(), specialty: d.specialty, bio: d.bio,
    avatar_url: d.avatarUrl ?? '', years_experience: d.yearsExperience ?? 0, rating,
    is_active: d.isActive !== false, created_at: d.createdAt ?? new Date(), updated_at: d.updatedAt ?? d.createdAt ?? new Date(),
  });
  for (const sid of new Set((d.services ?? []).map(hex))) {
    if (serviceById.has(sid)) dentistServiceRows.push({ dentist: id, service: sid });
    else warn('dentists', id, `service link to missing service ${sid} dropped`);
  }
  // The API uses the FIRST entry per weekday (Array.find); keep exactly that one.
  const seenDays = new Set();
  for (const w of d.workingDays ?? []) {
    const bad = !(Number.isInteger(w.day) && w.day >= 0 && w.day <= 6) ? `day ${w.day}`
      : !isTime(w.startTime) || !isTime(w.endTime) ? `times ${w.startTime}-${w.endTime}`
      : minutes(w.endTime) <= minutes(w.startTime) ? `end ${w.endTime} <= start ${w.startTime}`
      : !((w.slotMinutes ?? 30) >= 5 && (w.slotMinutes ?? 30) <= 240) ? `slotMinutes ${w.slotMinutes}`
      : null;
    if (bad) { warn('dentists', id, `working day dropped: invalid ${bad}`); continue; }
    if (seenDays.has(w.day)) { warn('dentists', id, `duplicate working day ${w.day} dropped (API ignored it)`); continue; }
    seenDays.add(w.day);
    hoursRows.push({ dentist: id, day_of_week: w.day, start_time: w.startTime, end_time: w.endTime, slot_minutes: w.slotMinutes ?? 30 });
  }
}
const dentistIdsOk = new Set(dentistRows.map((r) => r.public_id));

const appointmentRows = [];
const activeKeys = new Map();
for (const a of appointments) {
  const id = hex(a._id);
  const refs = { patient: hex(a.patient), dentist: hex(a.dentist), service: hex(a.service) };
  const missing = [
    !userIdsOk.has(refs.patient) && `patient ${refs.patient}`,
    !dentistIdsOk.has(refs.dentist) && `dentist ${refs.dentist}`,
    !serviceById.has(refs.service) && `service ${refs.service}`,
  ].filter(Boolean);
  if (missing.length) {
    (SKIP_ORPHANS ? skip : block)('appointments', id, `orphan reference: ${missing.join(', ')}`);
    continue;
  }
  if (!isDate(a.date) || !isTime(a.startTime) || !isTime(a.endTime)) { block('appointments', id, `invalid date/time ${a.date} ${a.startTime}-${a.endTime}`); continue; }
  if (minutes(a.endTime) <= minutes(a.startTime)) { block('appointments', id, `endTime <= startTime`); continue; }
  if (!STATUSES.has(a.status ?? 'pending')) { block('appointments', id, `unknown status ${a.status}`); continue; }
  if (tooLong('appointments', id, 'cancellationReason', a.cancellationReason, 500)) continue;
  const startsAt = clinicLocalToUtc(a.date, a.startTime);
  const endsAt = clinicLocalToUtc(a.date, a.endTime);
  const status = a.status ?? 'pending';
  if (status !== 'cancelled' && a.cancelledAt) warn('appointments', id, `status ${status} but cancelledAt is set (status changed after cancellation, BUG-05)`);
  if (status !== 'cancelled') {
    const key = `${refs.dentist}|${startsAt.toISOString()}`;
    if (activeKeys.has(key)) { block('appointments', id, `same dentist+start as ${activeKeys.get(key)} (both not cancelled)`); continue; }
    activeKeys.set(key, id);
  }
  appointmentRows.push({
    public_id: id, ...refs, starts_at: startsAt, ends_at: endsAt, status,
    notes: a.notes ?? null, admin_notes: a.adminNotes ?? null, cancellation_reason: a.cancellationReason ?? null,
    confirmed_at: a.confirmedAt ?? null, cancelled_at: a.cancelledAt ?? null,
    created_at: a.createdAt ?? new Date(), updated_at: a.updatedAt ?? a.createdAt ?? new Date(),
  });
}
// Overlaps (e.g. victims of the old booking race) are legal for the schema but need a human decision.
const byDentist = new Map();
for (const r of appointmentRows) {
  if (r.status === 'cancelled') continue;
  if (!byDentist.has(r.dentist)) byDentist.set(r.dentist, []);
  byDentist.get(r.dentist).push(r);
}
for (const rows of byDentist.values()) {
  rows.sort((x, y) => x.starts_at - y.starts_at);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].starts_at < rows[i - 1].ends_at) {
      warn('appointments', rows[i].public_id, `overlaps ${rows[i - 1].public_id} for the same dentist`);
    }
  }
}

const blockedRows = [];
for (const b of blockedSlots) {
  const id = hex(b._id);
  const dentist = hex(b.dentist);
  if (!dentistIdsOk.has(dentist)) { skip('blocked_slots', id, `orphan dentist ${dentist}`); continue; }
  if (!isDate(b.date) || !isTime(b.startTime) || !isTime(b.endTime) || minutes(b.endTime) <= minutes(b.startTime)) {
    skip('blocked_slots', id, `invalid date/time ${b.date} ${b.startTime}-${b.endTime}`);
    continue;
  }
  blockedRows.push({
    public_id: id, dentist, starts_at: clinicLocalToUtc(b.date, b.startTime), ends_at: clinicLocalToUtc(b.date, b.endTime),
    reason: b.reason ?? null, created_at: b.createdAt ?? new Date(), updated_at: b.updatedAt ?? b.createdAt ?? new Date(),
  });
}

function finish(code) {
  report.finishedAt = new Date().toISOString();
  writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  console.log(`report: ${REPORT_PATH}  blocking=${report.blocking.length} warnings=${report.warnings.length} skipped=${report.skipped.length}`);
  return mongo.close().then(() => process.exit(code));
}
if (report.blocking.length) {
  console.error('Blocking data issues found; nothing was written. Fix them in MongoDB (or use --skip-orphans) and re-run.');
  await finish(1);
}
if (VALIDATE_ONLY) {
  console.log('Validation finished; --validate-only, MySQL was not touched.');
  await finish(0);
}

// ---------------------------------------------------------------- load
const { default: mysql } = await import('mysql2/promise'); // loaded only when MySQL is needed
const ssl = process.env.DATABASE_SSL_CA
  ? { ca: readFileSync(process.env.DATABASE_SSL_CA, 'utf8'), rejectUnauthorized: true }
  : undefined;
const conn = await mysql.createConnection({ uri: DATABASE_URL, timezone: 'Z', ssl });
await conn.query("SET time_zone = '+00:00'");
await conn.query('SET SESSION information_schema_stats_expiry = 0');

async function insert(table, rows) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH).map((r) => cols.map((c) => r[c]));
    await conn.query(`INSERT INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(',')}) VALUES ?`, [chunk]);
  }
}
async function idMap(table) {
  const [rows] = await conn.query(`SELECT id, public_id FROM \`${table}\``);
  return new Map(rows.map((r) => [r.public_id, r.id]));
}

let exitCode = 0;
await conn.beginTransaction();
try {
  const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM users');
  if (n > 0) throw new Error('Target database is not empty; refusing to load.');

  await insert('users', userRows);
  const U = await idMap('users');
  await insert('user_roles', roleRows.map((r) => ({ user_id: U.get(r.user), role: r.role })));
  await insert('services', serviceRows);
  const S = await idMap('services');
  await insert('dentists', dentistRows);
  const D = await idMap('dentists');
  await insert('dentist_services', dentistServiceRows.map((r) => ({ dentist_id: D.get(r.dentist), service_id: S.get(r.service) })));
  await insert('dentist_working_hours', hoursRows.map(({ dentist, ...r }) => ({ dentist_id: D.get(dentist), ...r })));
  await insert('appointments', appointmentRows.map(({ patient, dentist, service, ...r }) => ({
    ...r, patient_id: U.get(patient), dentist_id: D.get(dentist), service_id: S.get(service),
  })));
  await insert('blocked_slots', blockedRows.map(({ dentist, ...r }) => ({ ...r, dentist_id: D.get(dentist) })));

  // ------------------------------------------------------------ verify (inside the transaction)
  const expected = {
    users: userRows.length, user_roles: roleRows.length, services: serviceRows.length, dentists: dentistRows.length,
    dentist_services: dentistServiceRows.length, dentist_working_hours: hoursRows.length,
    appointments: appointmentRows.length, blocked_slots: blockedRows.length,
  };
  report.counts.expected = expected;
  report.counts.loaded = {};
  for (const t of Object.keys(expected)) {
    const [[{ c }]] = await conn.query(`SELECT COUNT(*) AS c FROM \`${t}\``);
    report.counts.loaded[t] = c;
    if (c !== expected[t]) throw new Error(`Row count mismatch in ${t}: expected ${expected[t]}, loaded ${c}`);
  }

  const src = {
    users: userRows.map((r) => [r.public_id, r.email, r.password_hash, r.date_of_birth ?? ''].join('|')),
    user_roles: roleRows.map((r) => `${r.user}|${r.role}`),
    services: serviceRows.map((r) => [r.public_id, r.slug, r.duration_minutes, Number(r.price_estimate).toFixed(2), r.category, r.is_active ? 1 : 0].join('|')),
    dentists: dentistRows.map((r) => [r.public_id, r.full_name, Number(r.rating).toFixed(2), r.is_active ? 1 : 0].join('|')),
    dentist_working_hours: hoursRows.map((r) => [r.dentist, r.day_of_week, `${r.start_time}:00`, `${r.end_time}:00`, r.slot_minutes].join('|')),
    appointments: appointmentRows.map((r) => [r.public_id, r.patient, r.dentist, r.service, iso(r.starts_at), iso(r.ends_at), r.status].join('|')),
  };
  // rowsAsArray: the appointments query selects four columns named public_id; as objects they would collapse into one key.
  const q = async (sql) => (await conn.query({ sql, rowsAsArray: true }))[0]
    .map((r) => r.map((v) => (v instanceof Date ? v.toISOString() : v ?? '')).join('|'));
  const dst = {
    users: await q("SELECT public_id, email, password_hash, IFNULL(DATE_FORMAT(date_of_birth,'%Y-%m-%d'),'') FROM users"),
    user_roles: await q('SELECT u.public_id, r.role FROM user_roles r JOIN users u ON u.id = r.user_id'),
    services: await q('SELECT public_id, slug, duration_minutes, price_estimate, category, is_active FROM services'),
    dentists: await q('SELECT public_id, full_name, rating, is_active FROM dentists'),
    dentist_working_hours: await q('SELECT d.public_id, h.day_of_week, h.start_time, h.end_time, h.slot_minutes FROM dentist_working_hours h JOIN dentists d ON d.id = h.dentist_id'),
    appointments: await q(`SELECT a.public_id, u.public_id, d.public_id, s.public_id, a.starts_at, a.ends_at, a.status
                             FROM appointments a JOIN users u ON u.id = a.patient_id
                             JOIN dentists d ON d.id = a.dentist_id JOIN services s ON s.id = a.service_id`),
  };
  for (const t of Object.keys(src)) {
    const a = sha256(src[t]);
    const b = sha256(dst[t]);
    report.checksums[t] = { source: a, target: b, match: a === b };
    if (a !== b) throw new Error(`Checksum mismatch in ${t}`);
  }

  // Look the column up: not every table names it id (knex_migrations_lock uses \`index\`).
  const [ai] = await conn.query(
    `SELECT t.TABLE_NAME AS t, c.COLUMN_NAME AS col, t.AUTO_INCREMENT AS next_id
       FROM information_schema.TABLES t
       JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
      WHERE t.TABLE_SCHEMA = DATABASE() AND c.EXTRA LIKE '%auto_increment%'`,
  );
  for (const { t, col, next_id: nextId } of ai) {
    const [[{ m }]] = await conn.query(`SELECT IFNULL(MAX(\`${col}\`), 0) AS m FROM \`${t}\``);
    // information_schema reports NULL for a table that has never held a row.
    if (nextId == null ? m > 0 : nextId <= m) throw new Error(`AUTO_INCREMENT of ${t} (${nextId}) is not above MAX(${col}) ${m}`);
  }

  if (COMMIT) { await conn.commit(); console.log('Verification passed; COMMITTED.'); }
  else { await conn.rollback(); console.log('Verification passed; dry run, ROLLED BACK.'); }
} catch (err) {
  await conn.rollback();
  console.error('Migration failed, rolled back:', err.message);
  report.error = err.message;
  exitCode = 1;
}
await conn.end();
await finish(exitCode);
```

Run it from `apps/api` (MongoDB read-only credentials are enough for the source):

```bash
# Anytime, against production or a snapshot: no MySQL needed
MONGODB_URI=… node scripts/migrate-mongo-to-mysql.js --validate-only --report=preflight.json
# Dry run (loads, verifies, rolls back) and then the real run, as the migrator account over TLS
MONGODB_URI=… DATABASE_URL=mysql://ibtisama_migrator:…@db:3306/ibtisama DATABASE_SSL_CA=… \
  node scripts/migrate-mongo-to-mysql.js --report=dry-run.json
MONGODB_URI=… DATABASE_URL=… DATABASE_SSL_CA=… node scripts/migrate-mongo-to-mysql.js --commit --report=cutover.json
```

---

## 9. Database users and privileges

Three accounts, none of them `root`, each limited to what it needs.

```sql
-- deploy/mysql/users.sql: run once per environment as an administrator, over TLS.
-- Replace <APP_HOSTS> with the API/worker address pattern (e.g. '10.20.0.%') and each password with a
-- value from the secret manager (generate with: openssl rand -hex 24). Never commit real values.
-- Database name: ibtisama (adjust per environment).

-- Runtime account for the API and the worker: data only, no DDL, no access to other schemas.
CREATE USER 'ibtisama_app'@'<APP_HOSTS>' IDENTIFIED BY '<APP_PASSWORD>'
  REQUIRE SSL WITH MAX_USER_CONNECTIONS 30;
GRANT SELECT, INSERT, UPDATE, DELETE ON ibtisama.* TO 'ibtisama_app'@'<APP_HOSTS>';

-- Schema changes (knex migrate:*) and the one-off data migration. Used only by the deploy pipeline.
CREATE USER 'ibtisama_migrator'@'<APP_HOSTS>' IDENTIFIED BY '<MIGRATOR_PASSWORD>' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, INDEX, REFERENCES
  ON ibtisama.* TO 'ibtisama_migrator'@'<APP_HOSTS>';

-- Backups: consistent dumps (--single-transaction --source-data) and binlog streaming.
CREATE USER 'ibtisama_backup'@'<BACKUP_HOST>' IDENTIFIED BY '<BACKUP_PASSWORD>' REQUIRE SSL;
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT ON ibtisama.* TO 'ibtisama_backup'@'<BACKUP_HOST>';
GRANT RELOAD, REPLICATION CLIENT, REPLICATION SLAVE ON *.* TO 'ibtisama_backup'@'<BACKUP_HOST>';
```

| Account | Used by | Can | Cannot |
|---|---|---|---|
| `ibtisama_app` | API, worker | Read and write rows (including `SELECT … FOR UPDATE`, which needs `UPDATE`) | Any DDL, `TRUNCATE`, other schemas, more than 30 connections |
| `ibtisama_migrator` | Deploy pipeline, data migration | DDL on `ibtisama` only (`REFERENCES` is needed to create FKs) | Other schemas, global privileges |
| `ibtisama_backup` | Backup host | Consistent dumps, binlog streaming | Writing data |

Tested:

| Action | Result |
|---|---|
| App user, plain TCP (password cached) | `ERROR 1045 Access denied`: **`REQUIRE SSL` enforced** |
| App user, TLS with `VERIFY_IDENTITY` | Connected, `TLS_AES_256_GCM_SHA384` |
| App user: `SELECT`, `UPDATE` | allowed |
| App user: `DROP TABLE`, `CREATE TABLE`, `ALTER TABLE`, `TRUNCATE`, `SELECT … FROM mysql.user` | all `ERROR 1142 … command denied` |
| Migrator without `LOCK TABLES` | Baseline, rollback and full data migration all pass; the grant above is the minimum that passed |
| Backup user without `LOCK TABLES` | Dump passes, because `--single-transaction` does not lock tables |

Password rotation without downtime: `ALTER USER 'ibtisama_app'@'…' IDENTIFIED BY '<new>' RETAIN CURRENT PASSWORD;`, then roll out the new secret, then `ALTER USER … DISCARD OLD PASSWORD;`.

---

## 10. Local development, CI and docker-compose

### 10.1 docker-compose

**Untested here: Docker is unavailable on the audit machine.** The init script's SQL was executed against the test server.

This extends the `mysql` service in IMPLEMENTATION_PLAN P5-03 with the three accounts and an internal network:

```yaml
services:
  mysql:
    image: mysql:8.4
    command: ["--default-time-zone=+00:00", "--character-set-server=utf8mb4", "--collation-server=utf8mb4_0900_ai_ci",
              "--transaction-isolation=READ-COMMITTED", "--binlog-expire-logs-seconds=1209600",
              "--slow-query-log=ON", "--long-query-time=0.2", "--innodb-print-all-deadlocks=ON"]
    environment:
      MYSQL_ROOT_PASSWORD_FILE: /run/secrets/mysql_root
      MYSQL_DATABASE: ibtisama
      MYSQL_CLIENT_SUBNET: "172.28.0.%"
    secrets: [mysql_root, mysql_app, mysql_migrator, mysql_backup]
    volumes: [mysql-data:/var/lib/mysql, ./deploy/mysql/init:/docker-entrypoint-initdb.d:ro]
    networks: [backend]            # no "ports:": the database is not reachable from outside the host
    healthcheck:
      test: ["CMD-SHELL", "mysqladmin ping -uroot -p\"$$(cat /run/secrets/mysql_root)\" --silent"]
      interval: 5s
      retries: 30
networks:
  backend:
    internal: true
    ipam: { config: [{ subnet: 172.28.0.0/24 }] }
secrets:
  mysql_root:     { file: ./deploy/secrets/mysql_root.txt }      # each generated with: openssl rand -hex 24
  mysql_app:      { file: ./deploy/secrets/mysql_app.txt }
  mysql_migrator: { file: ./deploy/secrets/mysql_migrator.txt }
  mysql_backup:   { file: ./deploy/secrets/mysql_backup.txt }
```

`api`, `worker` and the backup job join `backend`; `nginx` and `web` stay on the public network. `deploy/secrets/` is git-ignored.

`deploy/mysql/init/01-users.sh` runs once, on first start:

```bash
#!/bin/bash
# deploy/mysql/init/01-users.sh: run by the official mysql image on FIRST start only (empty data dir).
# Passwords come from Docker secrets (hex strings, so they are safe inside SQL quotes).
# Single-host compose: the MySQL port is not published and the network is internal, so these accounts
# are restricted to the compose subnet instead of REQUIRE SSL. Use deploy/mysql/users.sql (REQUIRE SSL)
# whenever the database runs on another host or as a managed service.
set -euo pipefail
NET="${MYSQL_CLIENT_SUBNET:-172.28.0.%}"
mysql --protocol=socket -uroot -p"$(cat /run/secrets/mysql_root)" <<SQL
CREATE USER 'ibtisama_app'@'${NET}' IDENTIFIED BY '$(cat /run/secrets/mysql_app)' WITH MAX_USER_CONNECTIONS 30;
GRANT SELECT, INSERT, UPDATE, DELETE ON \`${MYSQL_DATABASE}\`.* TO 'ibtisama_app'@'${NET}';
CREATE USER 'ibtisama_migrator'@'${NET}' IDENTIFIED BY '$(cat /run/secrets/mysql_migrator)';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, INDEX, REFERENCES ON \`${MYSQL_DATABASE}\`.* TO 'ibtisama_migrator'@'${NET}';
CREATE USER 'ibtisama_backup'@'${NET}' IDENTIFIED BY '$(cat /run/secrets/mysql_backup)';
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT ON \`${MYSQL_DATABASE}\`.* TO 'ibtisama_backup'@'${NET}';
GRANT RELOAD, REPLICATION CLIENT, REPLICATION SLAVE ON *.* TO 'ibtisama_backup'@'${NET}';
SQL
```

### 10.2 CI

The `test-api` job in IMPLEMENTATION_PLAN P5-01 already starts a `mysql:8.4` service and runs `knex migrate:latest`. During Phase 3 it runs as a matrix on `DB_DRIVER: [mongo, mysql]`, and it must include:
- the repository contract suite on both drivers (P3-02);
- the booking race test, both variants ([§6.3](#63-concurrency-control-for-bookings));
- `migrate:latest` → `migrate:rollback` → `migrate:latest` (catches broken `down` functions);
- `migrate-mongo-to-mysql.js` dry run and commit against the seeded MongoDB, then `--commit` again, which must exit 1.

### 10.3 Local development

`docker compose up mysql` (or a local MySQL 8.4), then `npx knex migrate:latest` and `npm run seed -w @ibtisama/api`. The seed script gets a MySQL implementation behind the same production guard as P0-05: it refuses to run when `NODE_ENV=production`.

---

## 11. Backups & restore

### 11.1 Strategy

| What | How | Frequency | Where | Retention |
|---|---|---|---|---|
| Full logical dump | `mysqldump --single-transaction --source-data=2`, zstd, encrypted to a public key | Nightly, outside clinic hours | Backup host + off-site object storage with object lock, in KSA | 7 days local, 30 days off-site |
| Binary logs | `mysqlbinlog --read-from-remote-server --raw --stop-never`, streamed continuously | Continuous | Backup host + off-site hourly sync | 30 days |
| Managed-service snapshots (if hosted) | Provider PITR | Provider default | Provider | ≥ 7 days |
| Restore drill | Restore the latest dump + binlogs into a scratch instance, run checks | **Monthly**, automated (P5-06) | – | Keep the drill report |

**Targets:** RPO ≤ 1 minute with binlog streaming (≤ 24 h if streaming is down; it is monitored in [§13](#13-post-migration-monitoring)). RTO ≤ 1 hour. At clinic scale, restoring 100,000 appointments takes 6.5 s, so the RTO is people and process, not data volume.

Encryption keys: the backup host holds only the **public** key. The private key is kept offline by two named people (clinic owner + lead engineer) and is used in every monthly drill, so it is known to work.

### 11.2 Nightly backup script (tested)

`deploy/backup/mysql-backup.sh`. The `rclone` upload step is **untested** (no remote available); everything else ran.

```bash
#!/usr/bin/env bash
# Nightly logical backup of the clinic database: consistent InnoDB snapshot, compressed, encrypted to a
# public key (the backup host cannot decrypt), checked for completeness, then copied off-site.
# Credentials live in an option file (chmod 600), never on the command line:
#   [client] user=ibtisama_backup password=... host=... port=3306 ssl-mode=VERIFY_IDENTITY ssl-ca=/etc/ibtisama/mysql-ca.pem
set -euo pipefail
: "${MYSQL_DATABASE:?}" "${BACKUP_DIR:?}" "${GPG_RECIPIENT:?}"
OPTS="--defaults-extra-file=${MYSQL_OPTION_FILE:-/etc/ibtisama/backup.cnf}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT="$BACKUP_DIR/${MYSQL_DATABASE}-${STAMP}.sql.zst.gpg"
TAIL=$(mktemp)
trap 'rm -f "$TAIL" "$OUT.partial"' EXIT
umask 077

mysqldump "$OPTS" --single-transaction --source-data=2 --no-tablespaces --routines --triggers --events \
    --hex-blob --default-character-set=utf8mb4 "$MYSQL_DATABASE" \
  | tee >(tail -c 256 > "$TAIL") \
  | zstd -q -T0 -10 \
  | gpg --batch --yes --trust-model always --encrypt --recipient "$GPG_RECIPIENT" --output "$OUT.partial"

sleep 1 # let the tee'd tail process flush
grep -q -- '-- Dump completed' "$TAIL" || { echo "dump incomplete: no completion marker" >&2; exit 1; }
mv "$OUT.partial" "$OUT"
sha256sum "$OUT" > "$OUT.sha256"

if [[ -n "${OFFSITE_REMOTE:-}" ]]; then            # e.g. an rclone remote with object lock / 30-day lifecycle
  rclone copy --immutable "$OUT" "$OUT.sha256" "$OFFSITE_REMOTE/"
fi
find "$BACKUP_DIR" -name "${MYSQL_DATABASE}-*.sql.zst.gpg*" -mtime +"${LOCAL_RETENTION_DAYS:-7}" -delete
echo "backup ok: $OUT ($(stat -c %s "$OUT") bytes)"
```

| Test | Result |
|---|---|
| Run as `ibtisama_backup` over verified TLS | `backup ok`, encrypted file + `.sha256`; decrypts to a complete dump with the binlog position |
| Failure (database access denied) | Exit code 2, **no file left behind** |
| 100,000-appointment database (same `mysqldump` flags, zstd level 3) | Dump 0.2 s, 1.8 MB compressed (22 MB raw); restore 6.5 s; `CHECKSUM TABLE` matches |

### 11.3 Binlog streaming (tested)

`deploy/backup/binlog-stream.sh` runs as a long-lived service on the backup host, under systemd or as a compose service with `restart: always`. `mysqlbinlog` does not remember where it stopped, so the wrapper picks the start file:

```bash
#!/usr/bin/env bash
# deploy/backup/binlog-stream.sh: continuous off-host copy of the binary logs (run under systemd/compose
# with restart=always). On every (re)start it resumes from the newest file already copied, re-fetching
# that file from its beginning; on first start it begins with the oldest binlog the server still has.
set -euo pipefail
OPTS="--defaults-extra-file=${MYSQL_OPTION_FILE:-/etc/ibtisama/backup.cnf}"
DIR="${BINLOG_DIR:-/var/backups/ibtisama/binlogs}"
cd "$DIR"
START=$(ls -1 binlog.[0-9]* 2>/dev/null | sort | tail -1 || true)
[[ -n "$START" ]] || START=$(mysql "$OPTS" -N -e 'SHOW BINARY LOGS' | head -1 | cut -f1)
exec mysqlbinlog "$OPTS" --read-from-remote-server --raw --stop-never --result-file="$DIR/" "$START"
```

| Test | Result |
|---|---|
| First start, empty directory | Copied `binlog.000001`, **byte-identical** to the server's file; it contained a row written after the last dump |
| Restart after the server rotated to `binlog.000002` | Resumed from the newest local file, followed the rotation; both files byte-identical; a row written after the rotation is present |

### 11.4 Restore and point-in-time recovery

**Tested scenario:**
1. Take a nightly dump (10 appointments in the database at the time).
2. Write one appointment after the dump.
3. Run an accidental `DELETE FROM appointments`.
4. Recover to the moment before the `DELETE`.

The result: **11 appointments, with a fingerprint identical to the pre-incident state**, including the row written after the dump. Other tables: `CHECKSUM TABLE` matches.

```bash
# 1. Restore the newest dump into a NEW database (never over the damaged one)
gpg -d ibtisama-YYYYMMDDTHHMMSSZ.sql.zst.gpg | zstd -d > restore.sql
mysql -e "CREATE DATABASE ibtisama_restore CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
mysql ibtisama_restore < restore.sql

# 2. Where the dump stopped (8.0 writes MASTER_LOG_*, 8.4 writes SOURCE_LOG_*)
FILE=$(grep -oP "(MASTER|SOURCE)_LOG_FILE='\K[^']+" restore.sql | head -1)
START=$(grep -oP "(MASTER|SOURCE)_LOG_POS=\K\d+" restore.sql | head -1)

# 3. Find where the bad transaction starts (its GTID event), here the first DELETE on appointments
STOP=$(mysqlbinlog --start-position=$START --base64-output=DECODE-ROWS -v "$FILE" | awk '
  /^# at [0-9]+/ { pos=$3 } /GTID.*last_committed/ { tx=pos }
  /^### DELETE FROM `ibtisama`.`appointments`/ { print tx; exit }')

# 4. Replay everything between the dump and the incident into the restored copy.
#    NOTE: --rewrite-db is applied BEFORE --database, so --database must name the TARGET schema.
#    With --database=ibtisama the replay silently skips every row event (this happened in testing).
mysqlbinlog --start-position=$START --stop-position=$STOP \
  --rewrite-db='ibtisama->ibtisama_restore' --database=ibtisama_restore "$FILE" | mysql
#    If the binlog rotated in between, list every file in order: --start-position applies to the
#    first file and --stop-position to the last.

# 5. Verify (row counts, CHECKSUM TABLE on untouched tables, app smoke test against ibtisama_restore),
#    then point the API at the restored schema or copy the damaged table back.
```

### 11.5 Monthly restore drill (P5-06)

A scheduled CI job or cron on the backup host:
1. Starts a scratch MySQL 8.4.
2. Decrypts the newest dump and restores it.
3. Replays the binlogs from the dump position up to the present.
4. Checks that it worked:
   - row counts are within 1% of production;
   - `CHECK TABLE` passes;
   - the newest appointment is less than 24 h old;
   - an API smoke test (list services, availability) passes against the scratch database.
5. Posts the result to the team channel and destroys the scratch instance.

A drill that fails is an incident.

---

## 12. Cut-over runbook

### 12.1 Before the window

| When | Step | Owner |
|---|---|---|
| T-14 d | Go criteria 1, 2 and 5 met ([§1.3](#13-go-criteria-all-must-hold-before-the-cut-over-in-p3-05)). Production MySQL provisioned, users created ([§9](#9-database-users-and-privileges)), TLS verified, backups and binlog streaming running, one restore drill passed | Engineer |
| T-10 d | Anonymised production snapshot (`mongodump` → restore to staging, with names, phones, emails and notes replaced) → `--validate-only` → fix blocking issues **in MongoDB through the app or admin scripts** → repeat until 0 blocking | Engineer |
| T-7 d | Review the warnings with the clinic: overlapping appointments (call the patients), re-opened cancellations, dentists with dropped working days | Clinic manager |
| T-5 d | **Full rehearsal on staging**, timing every step below | Engineer |
| T-3 d | Announce the window: patients get a banner on the site; staff are told that password-reset links sent before the window stop working | Clinic manager |
| T-1 d | `--validate-only` on **production** (read-only, safe): still 0 blocking? Deploy freeze | Engineer |

### 12.2 The window (target ≤ 30 min, outside clinic hours)

| # | Step | Check before continuing | Rollback if it fails |
|---|---|---|---|
| 1 | nginx serves the maintenance page (HTTP 503, `Retry-After`); stop `api` and `worker` | No API process is connected to MongoDB | Start the API again |
| 2 | Final `mongodump --archive \| gpg -e` of MongoDB; record collection counts | Dump decrypts | – |
| 3 | On the **MySQL target only** (it holds nothing but dry-run leftovers): drop and recreate the schema, then `knex migrate:latest` as the migrator | 10 tables + `knex_migrations` | Step 1 rollback |
| 4 | `--validate-only` | 0 blocking, warnings identical to T-1 | Step 1 rollback |
| 5 | `--commit` | Exit 0, "Verification passed; COMMITTED"; counts match step 2 | Step 1 rollback (MongoDB was never modified) |
| 6 | Spot-check 5 known appointments, 3 patients and every dentist's working hours against MongoDB | Times identical in clinic time | Step 1 rollback |
| 7 | Start `api` and `worker` with `DB_DRIVER=mysql`; nginx serves traffic to **staff IPs only** | – | Set `DB_DRIVER=mongo`, restart |
| 8 | Smoke test as each role: login; list services and dentists; availability; book; cancel; rebook the cancelled slot; staff confirm/complete; admin dashboard; password-reset email arrives | All pass | Set `DB_DRIVER=mongo`, restart. No patient traffic has hit MySQL yet |
| 9 | Run the backup script once and check binlog streaming | Backup ok | – |
| 10 | Open to everyone; remove the banner | Error rate normal for 15 min | [§12.3](#123-rollback-after-go-live) |

**Point of no return:** step 10, when patients can write to MySQL. Before it, rollback means restarting the API on MongoDB, which was never modified, so no data is lost.

### 12.3 Rollback after go-live

Fixing forward is the default. If a defect makes the system unusable within the first 24 h, and the clinic owner and the engineer agree to roll back:
1. Enable maintenance mode.
2. List what changed in MySQL since go-live:
   ```sql
   SELECT 'appointment' kind, public_id, updated_at FROM appointments WHERE updated_at >= :go_live
   UNION ALL SELECT 'user', public_id, updated_at FROM users WHERE updated_at >= :go_live
   ORDER BY updated_at;
   ```
   At clinic volume this is tens of rows.
3. Restart the API with `DB_DRIVER=mongo` and re-enter those changes through the admin UI. A small script works too, since `public_id` equals the Mongo `_id`.
4. Leave maintenance mode; fix the defect; schedule a new window.

After 24 h, or after the first clinic day with normal traffic, roll forward only.

### 12.4 After the window

| When | Step |
|---|---|
| T+1 d | Review errors, slow queries and lock waits ([§13](#13-post-migration-monitoring)); confirm the nightly backup ran |
| T+7 d | First weekly review; first restore drill on MySQL production data |
| T+30 d | P3-06: archive the final encrypted MongoDB dump (retention per the clinic's medical-records policy), decommission MongoDB, remove Mongoose and the `DB_DRIVER` switch |

---

## 13. Post-migration monitoring

| Signal | Source | Alert when |
|---|---|---|
| API 5xx rate, p95 latency | Request logs / metrics (OPS-05) | 5xx > 1% over 5 min; p95 > 2× the pre-migration baseline |
| Slow queries | `slow_query_log` (> 200 ms) | Any repeated query; each one gets an `EXPLAIN` and a ticket |
| Lock waits and deadlocks | `Innodb_row_lock_waits`, `Innodb_row_lock_time_max`; error log (`innodb_print_all_deadlocks`) | Any deadlock; lock wait > 1 s |
| Connections | `Threads_connected`, `Aborted_connects`, `Connection_errors_max_connections` | > 70% of `max_connections`; any refused connection |
| 409 `slot_unavailable` rate | API metrics | Sudden rise (it could mean a broken availability endpoint) |
| Backups | Backup script exit code; newest off-site object | No successful backup in 26 h |
| Binlog streaming | Local streamed file vs `SHOW BINARY LOG STATUS` (8.4) | Lag > 5 min or process down |
| Disk | Data volume, binlog volume | > 75% |

---

## 14. Risks and open questions

### 14.1 Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Production data has blocking issues | Medium | Delays the window | Pre-flight on snapshots from T-10 d; fix in MongoDB |
| R2 | Existing double bookings (warnings) | High (BUG-02 is live today) | Patients turned away | Clinic calls affected patients before the window |
| R3 | Behaviour differs between the Mongo and MySQL repositories | Medium | Regressions | One contract suite, run on both drivers (P3-02) |
| R4 | Someone drops `isolationLevel: 'read committed'` | Low | Double bookings return | Server-wide READ-COMMITTED as a backstop; CI test variant with a read before the lock |
| R5 | Wrong clinic time zone | Low | Every appointment shifted | One `CLINIC_TZ`; step 6 spot checks in clinic time |
| R6 | JSON type drift (price as string, `1`/`0` booleans) | Medium | Visible UI changes | DTO conversions ([§3.4](#34-type-mapping-rules-for-repositories)); contract snapshot tests |
| R7 | Backups exist but cannot be restored | Low | Data loss | Monthly drill with the real private key |
| R8 | Tested on MySQL 8.0.46, target 8.4 | Low | Surprises at deploy | CI on `mysql:8.4` is a go criterion |
| R9 | Compose init script untested (no Docker during the audit) | Low | Setup delay | Verified as part of P5-03 |

### 14.2 Open questions for the clinic

1. **Hosting:** managed MySQL in a KSA region, or self-hosted on the clinic's VM? This decides how [§9](#9-database-users-and-privileges)–[§11](#11-backups--restore) are applied.
2. **Time zone:** confirm `Asia/Riyadh`, and that the clinic will not operate branches in other zones. If branches are planned, add `clinics.time_zone` before go-live; it is cheap now and expensive later.
3. **Window:** is a ≤ 30-minute maintenance window outside opening hours acceptable, and when?
4. **Backup keys:** which two people hold the backup decryption key?
5. **Overlapping appointments** found by the pre-flight: who contacts the patients?
6. **MongoDB archive retention** after decommissioning, per the clinic's medical-records retention policy.
7. **Arabic search normalisation** ([§4.4](#44-search)): wanted now or later?

---

## Appendix A. Test environment and evidence log

| Component | Version |
|---|---|
| OS | Linux 7.0 (Ubuntu 24.04 userland) |
| Node.js | 22.23.2 |
| MongoDB server | 8.0.32, single-node replica set `rs0`, throwaway data directory |
| MySQL server | 8.0.46 (Ubuntu package), throwaway data directory, port 3307. The developer's own MySQL on 3306 was not touched |
| `mongodb` driver | 6.20.0 (the copy installed with Mongoose) |
| `knex` / `mysql2` | 3.3.0 / 3.26.5. Fetched as tarballs because the npm registry timed out, so they ran in a scratch folder, not in the repository |
| TLS | Scratch CA + server certificate with `subjectAltName IP:127.0.0.1`, loaded with `ALTER INSTANCE RELOAD TLS` |
| Backup tools | `mysqldump`/`mysqlbinlog` 8.0.46, zstd, GnuPG (throwaway RSA-3072 key) |

| Data set | Contents |
|---|---|
| Audit MongoDB | The API's own seed + the audit's reproduction requests (AUDIT_REPORT Appendix A) |
| Bad-data MongoDB | 3 users, 3 services, 1 dentist, 6 appointments, 1 blocked slot with 14 planted problems ([§8.5](#85-results)) |
| Scale MongoDB | 20,000 patients, 8 services, 10 dentists × 5 working days, 100,000 non-overlapping appointments (January 2020 – September 2021) |
| EXPLAIN MySQL | 60,004 appointments, 4 dentists, 2,001 patients (2025–2030), generated directly in SQL |

Not executed:
- Docker / docker-compose (no permission on the audit machine);
- MySQL 8.4;
- the `rclone` upload;
- the GitHub Actions workflow;
- the monthly restore-drill job (its steps were run by hand in [§11.4](#114-restore-and-point-in-time-recovery));
- the `[mysqld]` settings in [§2.3](#23-server-settings) other than those the test server used (UTC, utf8mb4, strict `sql_mode`, binary logging in ROW format);
- the cut-over runbook as a whole. It is rehearsed on staging at T-5 d. All throwaway instances, databases, certificates and keys were deleted after testing.

## Appendix B. Files this plan adds to the repository

All files are added in Phase 3 or Phase 5, after approval. None exist yet.

| Path | Source in this document | Task |
|---|---|---|
| `apps/api/knexfile.js` | [§3.2](#32-appsapiknexfilejs-tested) | P3-01 |
| `apps/api/migrations/20261210000000_baseline.js` | [§7.1](#71-baseline-migration-tested) | P3-01 |
| `apps/api/migrations/sql/20261210000000_baseline.up.sql` | [§5](#5-target-schema-ddl) | P3-01 |
| `apps/api/src/repositories/mysql/*.js` (booking: [§6.3](#63-concurrency-control-for-bookings)) | [§4](#4-api-contract-and-identifiers), [§6.3](#63-concurrency-control-for-bookings) | P3-02 |
| `apps/api/scripts/migrate-mongo-to-mysql.js` | [§8.7](#87-code-tested) | P3-04 |
| `deploy/mysql/users.sql`, `deploy/mysql/init/01-users.sh` | [§9](#9-database-users-and-privileges), [§10.1](#101-docker-compose) | P3-01, P5-03 |
| `deploy/backup/mysql-backup.sh`, `deploy/backup/binlog-stream.sh` | [§11.2](#112-nightly-backup-script-tested), [§11.3](#113-binlog-streaming-tested) | P5-06 |
| `apps/api/package.json`: `knex`, `mysql2` | [§3.1](#31-libraries) | P3-01 |
