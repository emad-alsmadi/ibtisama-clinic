// Appointment dates and times are clinic wall-clock values ('2026-12-13', '09:00') in CLINIC_TZ.
// These helpers turn them into instants without depending on the server's own time zone,
// which is usually UTC in containers (BUG-03, BUG-11).
import { config } from '../config/env.js';

const formatters = new Map();

function formatterFor(timeZone) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function partsAt(utcMs, timeZone) {
  return Object.fromEntries(formatterFor(timeZone).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
}

function offsetMs(utcMs, timeZone) {
  const p = partsAt(utcMs, timeZone);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}

/** Clinic wall-clock date + time -> the UTC instant. Two passes so DST edges resolve correctly. */
export function clinicLocalToUtc(date, time, timeZone = config().clinicTimeZone) {
  const [y, mo, d] = date.split('-').map(Number);
  const naive = Date.UTC(y, mo - 1, d, Number(time.slice(0, 2)), Number(time.slice(3, 5)));
  const first = naive - offsetMs(naive, timeZone);
  return new Date(naive - offsetMs(first, timeZone));
}

/** The clinic's current calendar date and time, as 'YYYY-MM-DD' and 'HH:MM'. */
export function clinicNow(now = new Date(), timeZone = config().clinicTimeZone) {
  const p = partsAt(now.getTime(), timeZone);
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function clinicToday(now = new Date(), timeZone = config().clinicTimeZone) {
  return clinicNow(now, timeZone).date;
}

/** 'YYYY-MM-DD' plus a number of calendar days (may be negative). */
export function addDays(date, days) {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
}

/** True for a real calendar date in 'YYYY-MM-DD' form (rejects 2027-02-30). */
export function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return addDays(value, 0) === value;
}
