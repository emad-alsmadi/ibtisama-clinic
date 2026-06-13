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

  for (let t = start; t + serviceDuration <= end; t += step) {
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

export function canCancelAppointment(date, startTime, hoursBefore) {
  const appointmentDate = new Date(`${date}T${startTime}:00`);
  const now = new Date();
  const diffHours = (appointmentDate.getTime() - now.getTime()) / (1000 * 60 * 60);
  return diffHours >= hoursBefore;
}
