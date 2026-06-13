'use client';

import { use } from 'react';
import Link from 'next/link';
import { Calendar, Clock, ArrowRight } from 'lucide-react';
import { getLucideIcon } from '@/lib/icons';
import { PageTransition } from '@/components/ui/PageTransition';
import { useService } from '@/hooks/services/useServices';
import { SERVICE_CATEGORIES } from '@/lib/validation';

export default function ServiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: service, isLoading } = useService(id);

  if (isLoading) {
    return <div className="h-96 rounded-2xl bg-clinic-sky/50 animate-pulse" />;
  }

  if (!service) {
    return <p className="text-center text-trust-navy/50 py-20">الخدمة غير موجودة</p>;
  }

  const Icon = getLucideIcon(service.icon);

  return (
    <PageTransition>
      <Link href="/services" className="inline-flex items-center gap-1 text-sm text-clinical-blue mb-6 hover:underline">
        <ArrowRight className="w-4 h-4" /> العودة للخدمات
      </Link>
      <div className="glass-card p-8 max-w-3xl glow-teal">
        <div className="flex items-start gap-4 mb-6">
          <div className="w-16 h-16 rounded-2xl bg-medical-teal/10 flex items-center justify-center shrink-0">
            <Icon className="w-8 h-8 text-medical-teal" />
          </div>
          <div>
            <span className="text-xs text-clinical-blue font-medium">{SERVICE_CATEGORIES[service.category]}</span>
            <h1 className="text-3xl font-bold text-trust-navy">{service.name}</h1>
          </div>
        </div>
        <p className="text-trust-navy/70 leading-relaxed mb-6">{service.description}</p>
        <div className="flex flex-wrap gap-6 mb-8 text-sm">
          <span className="flex items-center gap-2 text-trust-navy/60">
            <Clock className="w-5 h-5 text-medical-teal" /> {service.durationMinutes} دقيقة
          </span>
          <span className="font-semibold text-medical-teal text-lg">يبدأ من {service.priceEstimate} ر.س</span>
        </div>
        <Link
          href={`/book?service=${service._id}`}
          className="inline-flex items-center gap-2 px-6 py-3 bg-medical-teal text-white rounded-xl font-semibold hover:bg-medical-teal/90 glow-teal"
        >
          <Calendar className="w-5 h-5" /> احجز هذه الخدمة
        </Link>
      </div>
    </PageTransition>
  );
}
