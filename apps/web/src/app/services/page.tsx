'use client';

import { useState } from 'react';
import { PageTransition } from '@/components/ui/PageTransition';
import { ServiceCard } from '@/components/cards/ServiceCard';
import { useServices } from '@/hooks/services/useServices';
import { SERVICE_CATEGORIES } from '@/lib/validation';
import { cn } from '@/lib/utils';

export default function ServicesPage() {
  const [category, setCategory] = useState<string>('');
  const [search, setSearch] = useState('');
  const { data, isLoading } = useServices({ category: category || undefined, q: search || undefined });

  return (
    <PageTransition>
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-trust-navy mb-2">خدماتنا الطبية</h1>
        <p className="text-trust-navy/60">اختر الخدمة المناسبة لاحتياجاتك</p>
      </div>

      <div className="flex flex-col sm:flex-row gap-4 mb-8">
        <input
          type="search"
          placeholder="ابحث عن خدمة..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30"
        />
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setCategory('')}
            className={cn('px-3 py-2 rounded-lg text-sm font-medium transition-colors', !category ? 'bg-medical-teal text-white' : 'bg-white/70 text-trust-navy/70 hover:bg-clinic-sky')}
          >
            الكل
          </button>
          {Object.entries(SERVICE_CATEGORIES).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setCategory(key)}
              className={cn('px-3 py-2 rounded-lg text-sm font-medium transition-colors', category === key ? 'bg-medical-teal text-white' : 'bg-white/70 text-trust-navy/70 hover:bg-clinic-sky')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-64 rounded-2xl bg-clinic-sky/50 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data?.services?.map((s, i) => (
            <ServiceCard key={s._id} service={s} index={i} />
          ))}
        </div>
      )}
    </PageTransition>
  );
}
