import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('البريد الإلكتروني غير صالح'),
  password: z.string().min(1, 'كلمة المرور مطلوبة'),
});

export const registerSchema = z.object({
  fullName: z.string().min(2, 'الاسم يجب أن يكون حرفين على الأقل'),
  email: z.string().email('البريد الإلكتروني غير صالح'),
  phone: z.string().min(9, 'رقم الهاتف غير صالح'),
  password: z.string().min(6, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل'),
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: 'كلمتا المرور غير متطابقتين',
  path: ['confirmPassword'],
});

export const profileSchema = z.object({
  fullName: z.string().min(2, 'الاسم يجب أن يكون حرفين على الأقل'),
  phone: z.string().min(9, 'رقم الهاتف غير صالح'),
  // An empty date input gives ''; the API rejects that as a date, so send nothing instead (BUG-09).
  dateOfBirth: z
    .string()
    .optional()
    .transform((value) => value || undefined),
  medicalNotes: z.string().optional(),
});

export const bookingSchema = z.object({
  serviceId: z.string().min(1, 'اختر الخدمة'),
  dentistId: z.string().min(1, 'اختر الطبيب'),
  date: z.string().min(1, 'اختر التاريخ'),
  startTime: z.string().min(1, 'اختر الوقت'),
  notes: z.string().optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email('البريد الإلكتروني غير صالح'),
});

export const resetPasswordSchema = z.object({
  password: z.string().min(6, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل'),
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: 'كلمتا المرور غير متطابقتين',
  path: ['confirmPassword'],
});

export type LoginInput = z.infer<typeof loginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ProfileInput = z.infer<typeof profileSchema>;
export type BookingInput = z.infer<typeof bookingSchema>;

export const SERVICE_CATEGORIES: Record<string, string> = {
  preventive: 'وقائي',
  restorative: 'ترميمي',
  surgical: 'جراحي',
  cosmetic: 'تجميلي',
  orthodontic: 'تقويم',
  pediatric: 'أطفال',
};

export const APPOINTMENT_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: 'قيد الانتظار', color: 'bg-amber-100 text-amber-800' },
  confirmed: { label: 'مؤكد', color: 'bg-clinic-mint text-medical-teal' },
  completed: { label: 'مكتمل', color: 'bg-blue-100 text-clinical-blue' },
  cancelled: { label: 'ملغى', color: 'bg-red-100 text-red-700' },
  no_show: { label: 'لم يحضر', color: 'bg-gray-100 text-gray-600' },
};
