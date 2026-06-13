'use client';

import Image from 'next/image';
import { PageTransition } from '@/components/ui/PageTransition';
import { useDentistsAdmin } from '@/hooks/dentists/useDentists';
import { Star } from 'lucide-react';

export default function AdminDentistsPage() {
  const { data: dentists, isLoading } = useDentistsAdmin();

  return (
    <PageTransition>
      <h1 className="text-2xl font-bold text-trust-navy mb-6">إدارة الأطباء</h1>

      {isLoading ? (
        <div className="h-64 animate-pulse bg-clinic-sky/50 rounded-2xl" />
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {dentists?.map((d) => (
            <div key={d._id} className="glass-card p-5 glow-teal flex gap-4">
              <div className="relative w-16 h-16 rounded-xl overflow-hidden shrink-0 bg-clinic-sky">
                {d.avatarUrl && <Image src={d.avatarUrl} alt={d.fullName} fill className="object-cover" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between">
                  <h3 className="font-bold text-trust-navy">{d.fullName}</h3>
                  <span className={`text-xs px-2 py-0.5 rounded-full ${d.isActive ? 'bg-clinic-mint text-medical-teal' : 'bg-red-100 text-red-600'}`}>
                    {d.isActive ? 'نشط' : 'معطّل'}
                  </span>
                </div>
                <p className="text-sm text-clinical-blue">{d.specialty}</p>
                <div className="flex items-center gap-3 mt-2 text-sm text-trust-navy/50">
                  <span>{d.yearsExperience} سنة</span>
                  <span className="flex items-center gap-1 text-amber-500"><Star className="w-3 h-3 fill-amber-500" /> {d.rating}</span>
                </div>
                <p className="text-xs text-trust-navy/40 mt-2">
                  أيام العمل: {d.workingDays?.map((w) => ['أحد','إثن','ثلا','أرب','خم','جم','سب'][w.day]).join('، ')}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </PageTransition>
  );
}
