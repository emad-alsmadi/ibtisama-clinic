import { PageTransition } from '@/components/ui/PageTransition';
import { CLINIC_INFO } from '@/lib/utils';
import { Phone, Mail, MapPin, Clock } from 'lucide-react';

export default function ContactPage() {
  return (
    <PageTransition>
      <div className="max-w-3xl mx-auto">
        <h1 className="text-3xl font-bold text-trust-navy mb-2">اتصل بنا</h1>
        <p className="text-trust-navy/60 mb-8">نحن هنا لمساعدتك</p>

        <div className="grid sm:grid-cols-2 gap-6 mb-8">
          {[
            { icon: Phone, label: 'الهاتف', value: CLINIC_INFO.phone },
            { icon: Mail, label: 'البريد', value: CLINIC_INFO.email },
            { icon: MapPin, label: 'العنوان', value: CLINIC_INFO.address },
            { icon: Clock, label: 'ساعات العمل', value: CLINIC_INFO.hours },
          ].map((item) => (
            <div key={item.label} className="glass-card p-6 glow-teal">
              <item.icon className="w-6 h-6 text-medical-teal mb-3" />
              <h3 className="font-semibold text-trust-navy mb-1">{item.label}</h3>
              <p className="text-sm text-trust-navy/60">{item.value}</p>
            </div>
          ))}
        </div>

        <div className="glass-card p-8 h-64 flex items-center justify-center text-trust-navy/40 glow-teal">
          <div className="text-center">
            <MapPin className="w-12 h-12 mx-auto mb-3 text-medical-teal/40" />
            <p>خريطة الموقع — قريباً</p>
            <p className="text-sm mt-1">{CLINIC_INFO.address}</p>
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
