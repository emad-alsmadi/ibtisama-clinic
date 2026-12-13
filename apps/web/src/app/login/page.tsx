'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { PageTransition } from '@/components/ui/PageTransition';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { loginSchema, type LoginInput } from '@/lib/validation';
import { safeRedirect } from '@/lib/utils';
import { LogIn } from 'lucide-react';

function LoginForm() {
  const { login, isAuthenticated, isLoading } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = safeRedirect(searchParams.get('redirect'));

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace(redirect);
    }
  }, [isLoading, isAuthenticated, redirect, router]);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginInput) => {
    try {
      await login(data.email, data.password);
      toast('تم تسجيل الدخول بنجاح', 'success');
      router.push(redirect);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'فشل تسجيل الدخول', 'error');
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
              <LogIn className="w-7 h-7 text-medical-teal" />
            </div>
            <h1 className="text-2xl font-bold text-trust-navy">تسجيل الدخول</h1>
            <p className="text-sm text-trust-navy/60 mt-1">مرحباً بعودتك إلى عيادة ابتسامة</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-trust-navy mb-1">البريد الإلكتروني</label>
              <input {...register('email')} type="email" className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30" />
              {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email.message}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-trust-navy mb-1">كلمة المرور</label>
              <input {...register('password')} type="password" className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30" />
              {errors.password && <p className="text-red-500 text-xs mt-1">{errors.password.message}</p>}
            </div>
            <div className="text-start">
              <Link href="/forgot-password" className="text-sm text-clinical-blue hover:underline">نسيت كلمة المرور؟</Link>
            </div>
            <button type="submit" disabled={isSubmitting} className="w-full py-3 bg-medical-teal text-white rounded-xl font-semibold hover:bg-medical-teal/90 disabled:opacity-50 glow-teal">
              {isSubmitting ? 'جاري الدخول...' : 'تسجيل الدخول'}
            </button>
          </form>

          <p className="text-center text-sm text-trust-navy/60 mt-6">
            ليس لديك حساب؟{' '}
            <Link href="/register" className="text-medical-teal font-semibold hover:underline">سجّل الآن</Link>
          </p>
        </div>
      </div>
    </PageTransition>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
