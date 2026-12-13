import { ApiError } from '../utils/apiResponse.js';

/** The only status changes an appointment may make (BUG-05). */
export const TRANSITIONS = Object.freeze({
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled', 'no_show'],
  completed: [],
  cancelled: [],
  no_show: [],
});

/** States in which an appointment holds its time slot. */
export const ACTIVE_STATUSES = Object.freeze(['pending', 'confirmed', 'completed', 'no_show']);

const STATUS_LABELS = {
  pending: 'قيد الانتظار',
  confirmed: 'مؤكد',
  completed: 'مكتمل',
  cancelled: 'ملغى',
  no_show: 'لم يحضر',
};

export function canTransition(from, to) {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new ApiError(
      409,
      `لا يمكن تغيير حالة الموعد من "${STATUS_LABELS[from] ?? from}" إلى "${STATUS_LABELS[to] ?? to}"`,
      'invalid_transition'
    );
  }
}
