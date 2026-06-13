'use client';

import { use } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AuthGuard } from '@/components/auth/AuthGuard';
import { PageTransition } from '@/components/ui/PageTransition';
import { useAppointment } from '@/hooks/appointments/useAppointments';
import { APPOINTMENT_STATUS } from '@/lib/validation';
import { formatArabicDate, formatTimeArabic, cn } from '@/lib/utils';
import type { Dentist, Service } from '@/lib/api';

export default function AppointmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: appointment, isLoading } = useAppointment(id);

  return (
    <AuthGuard>
      <PageTransition>
        <Link href="/appointments" className="inline-flex items-center gap-1 text-sm text-clinical-blue mb-6 hover:underline">
          <ArrowRight className="w-4 h-4" /> العودة للمواعيد
        </Link>

        {isLoading ? (
          <div className="h-64 rounded-2xl bg-clinic-sky/50 animate-pulse" />
        ) : appointment ? (
          <div className="glass-card p-8 max-w-2xl glow-teal">
            <div className="flex items-center justify-between mb-6">
              <h1 className="text-2xl font-bold text-trust-navy">تفاصيل الموعد</h1>
              <span className={cn('text-xs px-3 py-1 rounded-full font-medium', APPOINTMENT_STATUS[appointment.status]?.color)}>
                {APPOINTMENT_STATUS[appointment.status]?.label}
              </span>
            </div>
            <div className="space-y-4 text-sm">
              <div className="flex justify-between py-3 border-b border-border-soft/30">
                <span className="text-trust-navy/50">التاريخ</span>
                <span className="font-semibold">{formatArabicDate(appointment.date)}</span>
              </div>
              <div className="flex justify-between py-3 border-b border-border-soft/30">
                <span className="text-trust-navy/50">الوقت</span>
                <span className="font-semibold">{formatTimeArabic(appointment.startTime)} — {formatTimeArabic(appointment.endTime)}</span>
              </div>
              <div className="flex justify-between py-3 border-b border-border-soft/30">
                <span className="text-trust-navy/50">الخدمة</span>
                <span className="font-semibold">{(appointment.service as Service)?.name}</span>
              </div>
              <div className="flex justify-between py-3 border-b border-border-soft/30">
                <span className="text-trust-navy/50">الطبيب</span>
                <span className="font-semibold">{(appointment.dentist as Dentist)?.fullName}</span>
              </div>
              {appointment.notes && (
                <div className="py-3">
                  <span className="text-trust-navy/50 block mb-1">ملاحظات</span>
                  <p className="text-trust-navy/70">{appointment.notes}</p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <p className="text-center py-20 text-trust-navy/50">الموعد غير موجود</p>
        )}
      </PageTransition>
    </AuthGuard>
  );
}
