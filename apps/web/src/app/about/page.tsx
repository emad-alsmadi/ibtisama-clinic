import { PageTransition } from '@/components/ui/PageTransition';
import { CLINIC_INFO } from '@/lib/utils';
import { Heart, Award, Users } from 'lucide-react';

export default function AboutPage() {
  return (
    <PageTransition>
      <div className="max-w-3xl mx-auto">
        <h1 className="text-3xl font-bold text-trust-navy mb-2">من نحن</h1>
        <p className="text-trust-navy/60 mb-8">تعرّف على عيادة ابتسامة</p>

        <div className="glass-card p-8 mb-8 glow-teal">
          <p className="text-trust-navy/70 leading-relaxed mb-6">
            {CLINIC_INFO.name} ({CLINIC_INFO.nameEn}) هي عيادة أسنان حديثة تقدم رعاية طبية متكاملة
            بأحدث التقنيات. نؤمن بأن كل مريض يستحق ابتسامة صحية وجميلة في بيئة مريحة وآمنة.
          </p>
          <div className="grid sm:grid-cols-3 gap-4">
            {[
              { icon: Heart, title: 'رعاية شخصية', desc: 'نهتم بكل مريض على حدة' },
              { icon: Award, title: 'جودة عالية', desc: 'معايير طبية عالمية' },
              { icon: Users, title: 'فريق متخصص', desc: 'أطباء ذوو خبرة' },
            ].map((item) => (
              <div key={item.title} className="text-center p-4 rounded-xl bg-clinic-sky/30">
                <item.icon className="w-8 h-8 text-medical-teal mx-auto mb-2" />
                <h3 className="font-semibold text-trust-navy">{item.title}</h3>
                <p className="text-xs text-trust-navy/50 mt-1">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
