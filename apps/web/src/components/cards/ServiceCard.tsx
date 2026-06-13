'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { Calendar, Clock } from 'lucide-react';
import { getLucideIcon } from '@/lib/icons';
import type { Service } from '@/lib/api';
import { cardHover } from '@/lib/motion';
import { SERVICE_CATEGORIES } from '@/lib/validation';

interface ServiceCardProps {
  service: Service;
  index?: number;
}

export function ServiceCard({ service, index = 0 }: ServiceCardProps) {
  const IconComponent = getLucideIcon(service.icon);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06 }}
      whileHover="hover"
      variants={cardHover}
      className="glass-card p-6 glow-teal group"
    >
      <div className="w-12 h-12 rounded-xl bg-medical-teal/10 flex items-center justify-center mb-4 group-hover:bg-medical-teal/20 transition-colors">
        <IconComponent className="w-6 h-6 text-medical-teal" />
      </div>
      <span className="text-xs text-clinical-blue font-medium">{SERVICE_CATEGORIES[service.category]}</span>
      <h3 className="text-lg font-bold text-trust-navy mt-1 mb-2">{service.name}</h3>
      <p className="text-sm text-trust-navy/60 mb-4 line-clamp-2">{service.description}</p>
      <div className="flex items-center justify-between text-sm mb-4">
        <span className="flex items-center gap-1 text-trust-navy/50">
          <Clock className="w-4 h-4" /> {service.durationMinutes} دقيقة
        </span>
        <span className="font-semibold text-medical-teal">يبدأ من {service.priceEstimate} ر.س</span>
      </div>
      <div className="flex gap-2">
        <Link
          href={`/services/${service._id}`}
          className="flex-1 text-center py-2 rounded-lg text-sm text-clinical-blue hover:bg-clinic-sky/50 transition-colors"
        >
          التفاصيل
        </Link>
        <Link
          href={`/book?service=${service._id}`}
          className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg text-sm bg-medical-teal text-white hover:bg-medical-teal/90 transition-colors"
        >
          <Calendar className="w-4 h-4" />
          احجز
        </Link>
      </div>
    </motion.div>
  );
}
