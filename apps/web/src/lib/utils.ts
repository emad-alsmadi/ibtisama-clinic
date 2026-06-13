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

export function getMinDate() {
  return new Date().toISOString().split('T')[0];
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
