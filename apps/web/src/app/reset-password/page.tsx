'use client';

import { Suspense } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageTransition } from '@/components/ui/PageTransition';
import { useResetPassword } from '@/hooks/auth/useAuth';
import { useToast } from '@/providers/ToastProvider';
import { resetPasswordSchema, type ResetPasswordInput } from '@/lib/validation';
import { ExpiredResetLink } from '@/components/auth/ExpiredResetLink';
import { KeyRound } from 'lucide-react';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function ResetPasswordForm() {
  const token = useSearchParams().get('token') ?? '';
  const resetMutation = useResetPassword();
  const { toast } = useToast();
  const router = useRouter();

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
  });

  if (!TOKEN_PATTERN.test(token)) return <ExpiredResetLink />;

  const onSubmit = async (data: ResetPasswordInput) => {
    try {
      await resetMutation.mutateAsync({ token, password: data.password });
      toast('تم إعادة تعيين كلمة المرور', 'success');
      router.push('/login');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'حدث خطأ', 'error');
    }
  };

  return (
    <PageTransition>
      <div className="max-w-md mx-auto glass-card p-8 glow-teal">
        <div className="text-center mb-6">
          <KeyRound className="w-10 h-10 text-medical-teal mx-auto mb-3" />
          <h1 className="text-2xl font-bold text-trust-navy">إعادة تعيين كلمة المرور</h1>
        </div>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <input {...register('password')} type="password" autoComplete="new-password" placeholder="كلمة المرور الجديدة" className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70" />
            {errors.password && <p className="text-red-500 text-xs mt-1">{errors.password.message as string}</p>}
          </div>
          <div>
            <input {...register('confirmPassword')} type="password" autoComplete="new-password" placeholder="تأكيد كلمة المرور" className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70" />
            {errors.confirmPassword && <p className="text-red-500 text-xs mt-1">{errors.confirmPassword.message as string}</p>}
          </div>
          <button type="submit" disabled={isSubmitting} className="w-full py-3 bg-medical-teal text-white rounded-xl font-semibold glow-teal">
            {isSubmitting ? 'جاري الحفظ...' : 'حفظ كلمة المرور'}
          </button>
        </form>
      </div>
    </PageTransition>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPasswordForm />
    </Suspense>
  );
}
