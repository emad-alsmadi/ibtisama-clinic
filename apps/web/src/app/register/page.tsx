'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { PageTransition } from '@/components/ui/PageTransition';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { registerSchema, type RegisterInput } from '@/lib/validation';
import { UserPlus } from 'lucide-react';

export default function RegisterPage() {
  const { register: registerUser, isAuthenticated, isLoading } = useAuth();
  const { toast } = useToast();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace('/');
    }
  }, [isLoading, isAuthenticated, router]);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (data: RegisterInput) => {
    try {
      await registerUser({ fullName: data.fullName, email: data.email, phone: data.phone, password: data.password });
      toast('تم إنشاء حسابك بنجاح', 'success');
      router.push('/');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'فشل التسجيل', 'error');
    }
  };

  if (isLoading || isAuthenticated) {
    return (
      <div className="flex justify-center py-20">
        <div className="w-8 h-8 border-2 border-medical-teal border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <PageTransition>
      <div className="max-w-md mx-auto">
        <div className="glass-card p-8 glow-teal">
          <div className="text-center mb-8">
            <div className="w-14 h-14 rounded-2xl bg-medical-teal/10 flex items-center justify-center mx-auto mb-4">
              <UserPlus className="w-7 h-7 text-medical-teal" />
            </div>
            <h1 className="text-2xl font-bold text-trust-navy">إنشاء حساب</h1>
            <p className="text-sm text-trust-navy/60 mt-1">انضم إلى عيادة ابتسامة</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {(['fullName', 'email', 'phone', 'password', 'confirmPassword'] as const).map((field) => (
              <div key={field}>
                <label className="block text-sm font-medium text-trust-navy mb-1">
                  {{ fullName: 'الاسم الكامل', email: 'البريد الإلكتروني', phone: 'رقم الهاتف', password: 'كلمة المرور', confirmPassword: 'تأكيد كلمة المرور' }[field]}
                </label>
                <input
                  {...register(field)}
                  type={field.includes('password') ? 'password' : field === 'email' ? 'email' : 'text'}
                  className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30"
                />
                {errors[field] && <p className="text-red-500 text-xs mt-1">{errors[field]?.message}</p>}
              </div>
            ))}
            <button type="submit" disabled={isSubmitting} className="w-full py-3 bg-medical-teal text-white rounded-xl font-semibold disabled:opacity-50 glow-teal">
              {isSubmitting ? 'جاري التسجيل...' : 'إنشاء حساب'}
            </button>
          </form>

          <p className="text-center text-sm text-trust-navy/60 mt-6">
            لديك حساب؟{' '}
            <Link href="/login" className="text-medical-teal font-semibold hover:underline">سجّل الدخول</Link>
          </p>
        </div>
      </div>
    </PageTransition>
  );
}
