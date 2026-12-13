import Link from 'next/link';
import { PageTransition } from '@/components/ui/PageTransition';
import { KeyRound } from 'lucide-react';

export function ExpiredResetLink() {
  return (
    <PageTransition>
      <div className="max-w-md mx-auto glass-card p-8 glow-teal text-center">
        <KeyRound className="w-10 h-10 text-medical-teal mx-auto mb-3" />
        <h1 className="text-2xl font-bold text-trust-navy mb-2">رابط إعادة التعيين غير صالح</h1>
        <p className="text-sm text-trust-navy/60 mb-6">انتهت صلاحية هذا الرابط أو سبق استخدامه. اطلب رابطاً جديداً.</p>
        <Link href="/forgot-password" className="inline-block px-6 py-3 bg-medical-teal text-white rounded-xl font-semibold">
          طلب رابط جديد
        </Link>
      </div>
    </PageTransition>
  );
}
