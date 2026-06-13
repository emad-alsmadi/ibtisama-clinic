'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import Image from 'next/image';
import { Star, Calendar } from 'lucide-react';
import type { Dentist } from '@/lib/api';
import { cardHover } from '@/lib/motion';

interface DentistCardProps {
  dentist: Dentist;
  index?: number;
}

export function DentistCard({ dentist, index = 0 }: DentistCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06 }}
      whileHover="hover"
      variants={cardHover}
      className="glass-card overflow-hidden glow-teal group"
    >
      <div className="relative h-48 bg-clinic-sky">
        {dentist.avatarUrl ? (
          <Image src={dentist.avatarUrl} alt={dentist.fullName} fill className="object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-4xl">🦷</div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-trust-navy/60 to-transparent" />
        <div className="absolute bottom-3 start-3 end-3">
          <h3 className="text-white font-bold text-lg">{dentist.fullName}</h3>
          <p className="text-white/80 text-sm">{dentist.specialty}</p>
        </div>
      </div>
      <div className="p-5">
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm text-trust-navy/50">{dentist.yearsExperience} سنة خبرة</span>
          <span className="flex items-center gap-1 text-amber-500 text-sm font-semibold">
            <Star className="w-4 h-4 fill-amber-500" /> {dentist.rating}
          </span>
        </div>
        <p className="text-sm text-trust-navy/60 mb-4 line-clamp-2">{dentist.bio}</p>
        <div className="flex gap-2">
          <Link href={`/dentists/${dentist._id}`} className="flex-1 text-center py-2 rounded-lg text-sm text-clinical-blue hover:bg-clinic-sky/50">
            التفاصيل
          </Link>
          <Link href={`/book?dentist=${dentist._id}`} className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg text-sm bg-medical-teal text-white">
            <Calendar className="w-4 h-4" /> احجز
          </Link>
        </div>
      </div>
    </motion.div>
  );
}
