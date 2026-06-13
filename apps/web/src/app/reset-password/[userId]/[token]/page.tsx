'use client';

import { use } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { PageTransition } from '@/components/ui/PageTransition';
import { useResetPassword } from '@/hooks/auth/useAuth';
import { useToast } from '@/providers/ToastProvider';
import { resetPasswordSchema, type ResetPasswordInput } from '@/lib/validation';
import { KeyRound } from 'lucide-react';

export default function ResetPasswordPage({ params }: { params: Promise<{ userId: string; token: string }> }) {
  const { userId, token } = use(params);
  const resetMutation = useResetPassword();
  const { toast } = useToast();
  const router = useRouter();

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
  });

  const onSubmit = async (data: ResetPasswordInput) => {
    try {
      await resetMutation.mutateAsync({ userId, token, password: data.password });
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
            <input {...register('password')} type="password" placeholder="كلمة المرور الجديدة" className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70" />
            {errors.password && <p className="text-red-500 text-xs mt-1">{errors.password.message as string}</p>}
          </div>
          <div>
            <input {...register('confirmPassword')} type="password" placeholder="تأكيد كلمة المرور" className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70" />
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
