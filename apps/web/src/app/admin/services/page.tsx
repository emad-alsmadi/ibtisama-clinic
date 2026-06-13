'use client';

import { PageTransition } from '@/components/ui/PageTransition';
import { useServicesAdmin } from '@/hooks/services/useServices';
import { SERVICE_CATEGORIES } from '@/lib/validation';
import { Clock } from 'lucide-react';

export default function AdminServicesPage() {
  const { data: services, isLoading } = useServicesAdmin();

  return (
    <PageTransition>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-trust-navy">إدارة الخدمات</h1>
      </div>

      {isLoading ? (
        <div className="h-64 animate-pulse bg-clinic-sky/50 rounded-2xl" />
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {services?.map((s) => (
            <div key={s._id} className="glass-card p-5 glow-teal">
              <div className="flex items-start justify-between mb-2">
                <h3 className="font-bold text-trust-navy">{s.name}</h3>
                <span className={`text-xs px-2 py-0.5 rounded-full ${s.isActive ? 'bg-clinic-mint text-medical-teal' : 'bg-red-100 text-red-600'}`}>
                  {s.isActive ? 'نشط' : 'معطّل'}
                </span>
              </div>
              <p className="text-xs text-clinical-blue mb-2">{SERVICE_CATEGORIES[s.category]}</p>
              <p className="text-sm text-trust-navy/60 mb-3 line-clamp-2">{s.description}</p>
              <div className="flex items-center gap-4 text-sm text-trust-navy/50">
                <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {s.durationMinutes} د</span>
                <span className="text-medical-teal font-semibold">{s.priceEstimate} ر.س</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </PageTransition>
  );
}
