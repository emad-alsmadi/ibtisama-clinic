'use client';

import { PageTransition } from '@/components/ui/PageTransition';
import { DentistCard } from '@/components/cards/DentistCard';
import { useDentists } from '@/hooks/dentists/useDentists';

export default function DentistsPage() {
  const { data, isLoading } = useDentists();

  return (
    <PageTransition>
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-trust-navy mb-2">فريق الأطباء</h1>
        <p className="text-trust-navy/60">تعرّف على أطبائنا المتخصصين</p>
      </div>

      {isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-80 rounded-2xl bg-clinic-sky/50 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {data?.dentists?.map((d, i) => (
            <DentistCard key={d._id} dentist={d} index={i} />
          ))}
        </div>
      )}
    </PageTransition>
  );
}
