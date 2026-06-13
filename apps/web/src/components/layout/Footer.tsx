import Link from 'next/link';
import { Sparkles, Phone, Mail, MapPin } from 'lucide-react';
import { CLINIC_INFO } from '@/lib/utils';

export function Footer() {
  return (
    <footer className="mt-20 border-t border-border-soft/50 bg-white/40 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <div className="w-8 h-8 rounded-lg bg-medical-teal flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <span className="font-bold text-trust-navy">{CLINIC_INFO.name}</span>
            </div>
            <p className="text-sm text-trust-navy/60 leading-relaxed">
              عيادة أسنان حديثة تقدم أفضل رعاية لابتسامتك. احجز موعدك بسهولة أونلاين.
            </p>
          </div>
          <div>
            <h3 className="font-semibold text-trust-navy mb-4">روابط سريعة</h3>
            <div className="flex flex-col gap-2 text-sm">
              <Link href="/services" className="text-trust-navy/60 hover:text-medical-teal">الخدمات</Link>
              <Link href="/dentists" className="text-trust-navy/60 hover:text-medical-teal">الأطباء</Link>
              <Link href="/book" className="text-trust-navy/60 hover:text-medical-teal">احجز موعداً</Link>
              <Link href="/about" className="text-trust-navy/60 hover:text-medical-teal">من نحن</Link>
              <Link href="/contact" className="text-trust-navy/60 hover:text-medical-teal">اتصل بنا</Link>
            </div>
          </div>
          <div>
            <h3 className="font-semibold text-trust-navy mb-4">تواصل معنا</h3>
            <div className="flex flex-col gap-3 text-sm text-trust-navy/60">
              <span className="flex items-center gap-2"><Phone className="w-4 h-4 text-medical-teal" /> {CLINIC_INFO.phone}</span>
              <span className="flex items-center gap-2"><Mail className="w-4 h-4 text-medical-teal" /> {CLINIC_INFO.email}</span>
              <span className="flex items-center gap-2"><MapPin className="w-4 h-4 text-medical-teal" /> {CLINIC_INFO.address}</span>
            </div>
          </div>
        </div>
        <div className="mt-8 pt-6 border-t border-border-soft/30 text-center text-sm text-trust-navy/40">
          © <span suppressHydrationWarning>{new Date().getFullYear()}</span> {CLINIC_INFO.name} — جميع الحقوق محفوظة
        </div>
      </div>
    </footer>
  );
}
