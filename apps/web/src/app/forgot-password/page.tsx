'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { PageTransition } from '@/components/ui/PageTransition';
import { useForgotPassword } from '@/hooks/auth/useAuth';
import { useToast } from '@/providers/ToastProvider';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@/lib/validation';
import { Mail } from 'lucide-react';

export default function ForgotPasswordPage() {
  const forgotMutation = useForgotPassword();
  const { toast } = useToast();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  const onSubmit = async (data: ForgotPasswordInput) => {
    try {
      await forgotMutation.mutateAsync(data.email);
      toast('تم إرسال رابط إعادة التعيين', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'حدث خطأ', 'error');
    }
  };

  return (
    <PageTransition>
      <div className="max-w-md mx-auto glass-card p-8 glow-teal">
        <div className="text-center mb-6">
          <Mail className="w-10 h-10 text-medical-teal mx-auto mb-3" />
          <h1 className="text-2xl font-bold text-trust-navy">نسيت كلمة المرور</h1>
          <p className="text-sm text-trust-navy/60 mt-1">أدخل بريدك الإلكتروني لإرسال رابط إعادة التعيين</p>
        </div>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <input {...register('email')} type="email" placeholder="البريد الإلكتروني" className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30" />
          {errors.email && <p className="text-red-500 text-xs">{errors.email.message as string}</p>}
          <button type="submit" disabled={isSubmitting} className="w-full py-3 bg-medical-teal text-white rounded-xl font-semibold glow-teal">
            {isSubmitting ? 'جاري الإرسال...' : 'إرسال الرابط'}
          </button>
        </form>
        <p className="text-center mt-4">
          <Link href="/login" className="text-sm text-clinical-blue hover:underline">العودة لتسجيل الدخول</Link>
        </p>
      </div>
    </PageTransition>
  );
}
