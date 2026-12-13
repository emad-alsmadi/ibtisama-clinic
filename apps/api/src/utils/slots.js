import { clinicLocalToUtc } from './clinicTime.js';

/** "HH:MM", 00:00-23:59. */
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Slot lengths a dentist's day can be divided into. */
export const SLOT_MINUTES = Object.freeze([10, 15, 20, 30, 45, 60]);
const MINUTES_PER_DAY = 24 * 60;

export function parseTime(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function formatTime(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutes(time, minutes) {
  return formatTime(parseTime(time) + minutes);
}

export function getDayOfWeek(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  return d.getDay();
}

export function generateSlots(workingDay, serviceDuration, bookedRanges, blockedRanges) {
  const slots = [];
  const start = parseTime(workingDay.startTime);
  const end = parseTime(workingDay.endTime);
  const step = workingDay.slotMinutes;

  // A step of 0 (or NaN, or negative) used to spin this loop forever and freeze the API (SEC-09).
  // Validation now keeps such values out of the database; this guards rows written before it.
  if (!Number.isInteger(step) || step <= 0) {
    throw new Error(`Invalid slotMinutes ${JSON.stringify(step)} for working day ${workingDay.day}`);
  }
  if (!Number.isInteger(serviceDuration) || serviceDuration <= 0) {
    throw new Error(`Invalid service duration ${JSON.stringify(serviceDuration)}`);
  }

  for (let t = start, i = 0; t + serviceDuration <= end && i < MINUTES_PER_DAY; t += step, i += 1) {
    const slotStart = formatTime(t);
    const slotEnd = formatTime(t + serviceDuration);

    const overlaps = (ranges) =>
      ranges.some((r) => {
        const rs = parseTime(r.startTime);
        const re = parseTime(r.endTime);
        return t < re && t + serviceDuration > rs;
      });

    const available = !overlaps(bookedRanges) && !overlaps(blockedRanges);
    slots.push({ startTime: slotStart, endTime: slotEnd, available });
  }

  return slots;
}

/** True while the appointment starts at least `hoursBefore` hours from now, in clinic time (BUG-11). */
export function canCancelAppointment(date, startTime, hoursBefore, now = new Date()) {
  const startsAt = clinicLocalToUtc(date, startTime);
  return startsAt.getTime() - now.getTime() >= hoursBefore * 60 * 60 * 1000;
}
