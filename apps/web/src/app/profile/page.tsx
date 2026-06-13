'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AuthGuard } from '@/components/auth/AuthGuard';
import { PageTransition } from '@/components/ui/PageTransition';
import { useAuth } from '@/providers/AuthProvider';
import { useUpdateProfile } from '@/hooks/auth/useAuth';
import { useToast } from '@/providers/ToastProvider';
import { profileSchema, type ProfileInput } from '@/lib/validation';
import { User } from 'lucide-react';
import { useEffect } from 'react';

export default function ProfilePage() {
  const { user } = useAuth();
  const updateProfile = useUpdateProfile();
  const { toast } = useToast();

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<ProfileInput>({
    resolver: zodResolver(profileSchema),
  });

  useEffect(() => {
    if (user) {
      reset({
        fullName: user.fullName,
        phone: user.phone,
        dateOfBirth: user.dateOfBirth?.split('T')[0] || '',
        medicalNotes: user.medicalNotes || '',
      });
    }
  }, [user, reset]);

  const onSubmit = async (data: ProfileInput) => {
    try {
      await updateProfile.mutateAsync(data);
      toast('تم تحديث الملف الشخصي', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'فشل التحديث', 'error');
    }
  };

  return (
    <AuthGuard>
      <PageTransition>
        <div className="max-w-lg mx-auto">
          <div className="glass-card p-8 glow-teal">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-12 h-12 rounded-xl bg-medical-teal/10 flex items-center justify-center">
                <User className="w-6 h-6 text-medical-teal" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-trust-navy">حسابي</h1>
                <p className="text-sm text-trust-navy/60">{user?.email}</p>
              </div>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">الاسم الكامل</label>
                <input {...register('fullName')} className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30" />
                {errors.fullName && <p className="text-red-500 text-xs mt-1">{errors.fullName.message}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">رقم الهاتف</label>
                <input {...register('phone')} className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30" />
                {errors.phone && <p className="text-red-500 text-xs mt-1">{errors.phone.message}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">تاريخ الميلاد</label>
                <input {...register('dateOfBirth')} type="date" className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">ملاحظات طبية (حساسية، أدوية)</label>
                <textarea {...register('medicalNotes')} rows={3} className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30" />
              </div>
              <button type="submit" disabled={isSubmitting} className="w-full py-3 bg-medical-teal text-white rounded-xl font-semibold glow-teal">
                {isSubmitting ? 'جاري الحفظ...' : 'حفظ التغييرات'}
              </button>
            </form>
          </div>
        </div>
      </PageTransition>
    </AuthGuard>
  );
}
