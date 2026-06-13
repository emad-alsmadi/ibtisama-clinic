'use client';

import { motion } from 'framer-motion';
import { cn, formatArabicDate, formatTimeArabic } from '@/lib/utils';
import { APPOINTMENT_STATUS } from '@/lib/validation';
import type { Appointment, Dentist, Service } from '@/lib/api';
import { Calendar, Clock, User, Stethoscope } from 'lucide-react';
import Link from 'next/link';

interface AppointmentCardProps {
  appointment: Appointment;
  showActions?: boolean;
  onCancel?: (id: string) => void;
}

export function AppointmentCard({ appointment, showActions, onCancel }: AppointmentCardProps) {
  const status = APPOINTMENT_STATUS[appointment.status];
  const dentist = appointment.dentist as Dentist;
  const service = appointment.service as Service;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      className="glass-card p-5 glow-teal"
    >
      <div className="flex items-start justify-between mb-4">
        <div>
          <span className={cn('text-xs px-2.5 py-1 rounded-full font-medium', status?.color)}>
            {status?.label}
          </span>
        </div>
        <Link href={`/appointments/${appointment._id}`} className="text-sm text-clinical-blue hover:underline">
          التفاصيل
        </Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <div className="flex items-center gap-2 text-trust-navy/70">
          <Calendar className="w-4 h-4 text-medical-teal" />
          {formatArabicDate(appointment.date)}
        </div>
        <div className="flex items-center gap-2 text-trust-navy/70">
          <Clock className="w-4 h-4 text-medical-teal" />
          {formatTimeArabic(appointment.startTime)} — {formatTimeArabic(appointment.endTime)}
        </div>
        <div className="flex items-center gap-2 text-trust-navy/70">
          <Stethoscope className="w-4 h-4 text-medical-teal" />
          {service?.name || '—'}
        </div>
        <div className="flex items-center gap-2 text-trust-navy/70">
          <User className="w-4 h-4 text-medical-teal" />
          {dentist?.fullName || '—'}
        </div>
      </div>
      {showActions && appointment.status !== 'cancelled' && appointment.status !== 'completed' && onCancel && (
        <button
          onClick={() => onCancel(appointment._id)}
          className="mt-4 text-sm text-red-600 hover:text-red-700 hover:bg-red-50 px-3 py-2 rounded-lg transition-colors"
        >
          إلغاء الموعد
        </button>
      )}
    </motion.div>
  );
}
