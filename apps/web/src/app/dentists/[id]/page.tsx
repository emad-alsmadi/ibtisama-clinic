'use client';

import { use } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Calendar, Star, ArrowRight } from 'lucide-react';
import { PageTransition } from '@/components/ui/PageTransition';
import { useDentist } from '@/hooks/dentists/useDentists';

export default function DentistDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: dentist, isLoading } = useDentist(id);

  if (isLoading) return <div className="h-96 rounded-2xl bg-clinic-sky/50 animate-pulse" />;
  if (!dentist) return <p className="text-center py-20 text-trust-navy/50">الطبيب غير موجود</p>;

  return (
    <PageTransition>
      <Link href="/dentists" className="inline-flex items-center gap-1 text-sm text-clinical-blue mb-6 hover:underline">
        <ArrowRight className="w-4 h-4" /> العودة للأطباء
      </Link>
      <div className="glass-card overflow-hidden max-w-3xl glow-teal">
        <div className="relative h-56 bg-clinic-sky">
          {dentist.avatarUrl && (
            <Image src={dentist.avatarUrl} alt={dentist.fullName} fill className="object-cover" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-trust-navy/70 to-transparent" />
          <div className="absolute bottom-4 start-6">
            <h1 className="text-3xl font-bold text-white">{dentist.fullName}</h1>
            <p className="text-white/80">{dentist.specialty}</p>
          </div>
        </div>
        <div className="p-8">
          <div className="flex gap-6 mb-6 text-sm">
            <span className="text-trust-navy/60">{dentist.yearsExperience} سنة خبرة</span>
            <span className="flex items-center gap-1 text-amber-500 font-semibold">
              <Star className="w-4 h-4 fill-amber-500" /> {dentist.rating}
            </span>
          </div>
          <p className="text-trust-navy/70 leading-relaxed mb-8">{dentist.bio}</p>
          <Link
            href={`/book?dentist=${dentist._id}`}
            className="inline-flex items-center gap-2 px-6 py-3 bg-medical-teal text-white rounded-xl font-semibold glow-teal"
          >
            <Calendar className="w-5 h-5" /> احجز مع {dentist.fullName.split(' ').pop()}
          </Link>
        </div>
      </div>
    </PageTransition>
  );
}
