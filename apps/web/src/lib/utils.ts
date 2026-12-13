import { format, parseISO } from 'date-fns';
import { arSA } from 'date-fns/locale';

export function formatArabicDate(dateStr: string, fmt = 'EEEE، d MMMM yyyy') {
  if (!dateStr) return '—';
  try {
    const parsed = parseISO(dateStr);
    if (Number.isNaN(parsed.getTime())) return dateStr;
    return format(parsed, fmt, { locale: arSA });
  } catch {
    return dateStr;
  }
}

export function formatTimeArabic(time: string) {
  if (!time) return '—';
  const [h, m] = time.split(':').map(Number);
  const period = h < 12 ? 'صباحاً' : 'مساءً';
  const hour12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

export function cn(...classes: (string | false | undefined | null)[]) {
  return classes.filter(Boolean).join(' ');
}

export function isStaff(roles: string[]) {
  return roles.includes('admin') || roles.includes('receptionist');
}

/** The clinic's time zone; the API uses the same default (CLINIC_TZ). */
export const CLINIC_TIME_ZONE = process.env.NEXT_PUBLIC_CLINIC_TZ || 'Asia/Riyadh';

/** Today's date in the clinic, as YYYY-MM-DD. Not UTC: between 00:00 and 03:00 in Riyadh, UTC is still yesterday (BUG-03). */
const SAME_ORIGIN_BASE = 'http://same-origin.invalid';

/**
 * A post-login destination that stays on this site (SEC-11). Accepts only a path such as
 * "/appointments?x=1"; anything that would leave the origin ("https://evil.example", "//evil.example",
 * "/\\evil.example", or the same with tabs or newlines that browsers strip) gives the fallback.
 */
export function safeRedirect(target: string | null | undefined, fallback = '/') {
  if (!target || !target.startsWith('/')) return fallback;
  try {
    const url = new URL(target, SAME_ORIGIN_BASE);
    if (url.origin !== SAME_ORIGIN_BASE) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

export function getMinDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TIME_ZONE }).format(new Date());
}

export const TESTIMONIALS = [
  { name: 'فاطمة العتيبي', text: 'تجربة رائعة! الموظفون محترفون والعيادة نظيفة جداً.', rating: 5 },
  { name: 'محمد الدوسري', text: 'حجزت موعدي أونلاين بسهولة، أنصح بها بشدة.', rating: 5 },
  { name: 'نورا القحطاني', text: 'د. سارة ممتازة في تجميل الأسنان، نتائج مذهلة!', rating: 5 },
];

export const CLINIC_INFO = {
  name: 'عيادة ابتسامة',
  nameEn: 'Ibtisama Dental Clinic',
  phone: '920012345',
  email: 'info@ibtisama-clinic.com',
  address: 'شارع الملك فهد، حي العليا، الرياض',
  hours: 'الأحد — الخميس: 9:00 — 17:00 | الجمعة: 9:00 — 14:00',
};
