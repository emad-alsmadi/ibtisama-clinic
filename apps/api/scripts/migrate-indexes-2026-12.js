// Phase 0 database changes for an existing deployment. Run once per environment during deploy,
// before starting the new API version; never from app start.
//
//   npm run migrate:2026-12            dry run: checks and prints what it would change
//   npm run migrate:2026-12 -- --apply makes the changes
//
// It is safe to run again: every step checks the current state first.
//
// 1. Requires a replica set: booking now runs in a transaction (BUG-02).
// 2. Refuses if two active appointments share a dentist and start time (the new index needs that).
// 3. Replaces the unique index on {dentist, date, startTime} with one that ignores cancelled
//    appointments (BUG-01), and adds the query indexes the models declare.
// 4. Removes the plain-text `resetToken` left by the old reset flow (SEC-04).
// 5. Copies each patient's current medicalNotes into the new staffNotes, marked for review: until
//    now staff notes and the patient's own notes shared one field, so the value cannot be
//    attributed (BUG-07). The patient keeps their copy; staff keep theirs out of the patient's reach.
// 6. Warns about data the old code let in: overlapping bookings (BUG-02, BUG-05) and invalid
//    working hours (SEC-09). Those need a person to decide; nothing is changed for them.
import 'dotenv/config';
import mongoose from 'mongoose';
import { ACTIVE_STATUSES } from '../src/domain/appointmentStatus.js';
import { parseTime, SLOT_MINUTES, TIME_PATTERN } from '../src/utils/slots.js';
import { connect, describeUri, disconnect, fail, mongoUri, parseArgs } from './lib/cli.js';

const LEGACY_SLOT_INDEX = 'dentist_1_date_1_startTime_1';
const APPOINTMENT_INDEXES = [
  {
    key: { dentist: 1, date: 1, startTime: 1 },
    options: { unique: true, name: 'uniq_active_slot', partialFilterExpression: { status: { $in: [...ACTIVE_STATUSES] } } },
  },
  { key: { patient: 1, date: -1, startTime: -1 }, options: { name: 'patient_history' } },
  { key: { date: 1, startTime: 1 }, options: { name: 'by_date' } },
];
const BLOCKED_SLOT_INDEXES = [{ key: { dentist: 1, date: 1 }, options: { name: 'dentist_day' } }];

const args = parseArgs(process.argv.slice(2));
const apply = args.apply === true;
const say = (msg) => console.log(`${apply ? '' : '[dry run] '}${msg}`);

async function indexNames(collection) {
  try {
    return (await collection.indexes()).map((i) => i.name);
  } catch (err) {
    if (err.codeName === 'NamespaceNotFound') return [];
    throw err;
  }
}

async function ensureIndexes(collection, specs, existing) {
  for (const { key, options } of specs) {
    if (existing.includes(options.name)) continue;
    say(`إنشاء الفهرس ${collection.collectionName}.${options.name}`);
    if (apply) await collection.createIndex(key, options);
  }
}

function findOverlaps(appointments) {
  const byDentistDay = new Map();
  for (const a of appointments) {
    const k = `${a.dentist}|${a.date}`;
    if (!byDentistDay.has(k)) byDentistDay.set(k, []);
    byDentistDay.get(k).push(a);
  }
  const overlaps = [];
  for (const list of byDentistDay.values()) {
    list.sort((x, y) => x.startTime.localeCompare(y.startTime));
    for (let i = 1; i < list.length; i += 1) {
      if (list[i].startTime < list[i - 1].endTime) overlaps.push([list[i - 1], list[i]]);
    }
  }
  return overlaps;
}

function invalidWorkingDay(w) {
  return (
    !TIME_PATTERN.test(w.startTime ?? '') ||
    !TIME_PATTERN.test(w.endTime ?? '') ||
    parseTime(w.endTime) <= parseTime(w.startTime) ||
    !SLOT_MINUTES.includes(w.slotMinutes)
  );
}

async function main() {
  const uri = mongoUri();
  await connect(uri);
  const db = mongoose.connection.db;
  console.log(`قاعدة البيانات: ${describeUri(uri)}${apply ? '' : ' (تجربة بلا تغييرات؛ أضف --apply للتنفيذ)'}`);

  // 1. Replica set
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    await disconnect();
    fail('MongoDB ليس replica set: الحجز يستخدم المعاملات ولن يعمل. شغّل mongod مع --replSet (أو استخدم Atlas) ثم أعد المحاولة.');
  }

  const appointments = db.collection('appointments');
  const active = await appointments
    .find({ status: { $in: [...ACTIVE_STATUSES] } }, { projection: { dentist: 1, date: 1, startTime: 1, endTime: 1, status: 1 } })
    .toArray();

  // 2. Duplicates that would block the unique index
  const seen = new Map();
  const duplicates = [];
  for (const a of active) {
    const k = `${a.dentist}|${a.date}|${a.startTime}`;
    if (seen.has(k)) duplicates.push([seen.get(k), a]);
    else seen.set(k, a);
  }
  if (duplicates.length) {
    for (const [a, b] of duplicates) console.error(`  ${a.date} ${a.startTime} الطبيب ${a.dentist}: ${a._id} و ${b._id}`);
    await disconnect();
    fail(`${duplicates.length} موعداً نشطاً مكرراً على نفس الطبيب والوقت. ألغِ أحد كل زوج ثم أعد التشغيل.`);
  }

  // 3. Indexes: create the partial index first, then drop the old one, so the slot is never unprotected.
  const existing = await indexNames(appointments);
  await ensureIndexes(appointments, APPOINTMENT_INDEXES, existing);
  if (existing.includes(LEGACY_SLOT_INDEX)) {
    say(`حذف الفهرس القديم appointments.${LEGACY_SLOT_INDEX}`);
    if (apply) await appointments.dropIndex(LEGACY_SLOT_INDEX);
  }
  const blocked = db.collection('blockedslots');
  await ensureIndexes(blocked, BLOCKED_SLOT_INDEXES, await indexNames(blocked));

  // 4. Legacy plain-text reset tokens
  const users = db.collection('users');
  const legacy = await users.countDocuments({ resetToken: { $exists: true } });
  if (legacy) {
    say(`إزالة resetToken القديم من ${legacy} مستخدم`);
    if (apply) {
      await users.updateMany(
        { resetToken: { $exists: true }, resetTokenHash: { $exists: false } },
        { $unset: { resetToken: '', resetTokenExpiry: '' } }
      );
      await users.updateMany({ resetToken: { $exists: true } }, { $unset: { resetToken: '' } });
    }
  }

  // 5. Notes split
  const STAFF_NOTES_REVIEW = '[للمراجعة: نُسخت من الملاحظات الطبية قبل فصل ملاحظات الطاقم، وقد يكون كاتبها المريض أو الطاقم]';
  const notesFilter = { roles: 'patient', medicalNotes: { $nin: [null, ''] }, staffNotes: { $exists: false } };
  const toCopy = await users.countDocuments(notesFilter);
  if (toCopy) {
    say(`نسخ الملاحظات الطبية الحالية إلى staffNotes (للمراجعة) لـ ${toCopy} مريض`);
    if (apply) {
      await users.updateMany(notesFilter, [
        { $set: { staffNotes: { $concat: [STAFF_NOTES_REVIEW, '\n', '$medicalNotes'] }, staffNotesUpdatedAt: '$$NOW' } },
      ]);
    }
  }

  // 6. Warnings only
  const overlaps = findOverlaps(active);
  if (overlaps.length) {
    console.warn(`⚠ ${overlaps.length} زوجاً من المواعيد النشطة المتداخلة (من قبل الإصلاح). راجعها مع العيادة:`);
    for (const [a, b] of overlaps.slice(0, 20)) {
      console.warn(`  ${a.date} الطبيب ${a.dentist}: ${a.startTime}-${a.endTime} (${a._id}) و ${b.startTime}-${b.endTime} (${b._id})`);
    }
  }
  const dentists = await db.collection('dentists').find({}, { projection: { fullName: 1, workingDays: 1 } }).toArray();
  for (const d of dentists) {
    const bad = (d.workingDays ?? []).filter(invalidWorkingDay);
    if (bad.length) console.warn(`⚠ ساعات عمل غير صالحة للطبيب ${d.fullName} (${d._id}): ${JSON.stringify(bad)}. صحّحها من لوحة الإدارة.`);
  }

  console.log(apply ? '✓ اكتملت الترحيلة' : '✓ انتهت التجربة؛ لم يتغير شيء');
  await disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
