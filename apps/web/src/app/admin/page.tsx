'use client';

import { PageTransition } from '@/components/ui/PageTransition';
import { useDashboardStats } from '@/hooks/appointments/useAppointments';
import { formatTimeArabic } from '@/lib/utils';
import type { Appointment, Dentist, Service, User } from '@/lib/api';
import { APPOINTMENT_STATUS } from '@/lib/validation';
import { Calendar, TrendingUp, BarChart3 } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function AdminDashboard() {
  const { data, isLoading } = useDashboardStats();

  if (isLoading) {
    return <div className="h-96 rounded-2xl bg-clinic-sky/50 animate-pulse" />;
  }

  return (
    <PageTransition>
      <h1 className="text-2xl font-bold text-trust-navy mb-6">لوحة التحكم</h1>

      <div className="grid sm:grid-cols-2 gap-4 mb-8">
        <div className="glass-card p-6 glow-teal">
          <div className="flex items-center gap-3 mb-2">
            <Calendar className="w-5 h-5 text-medical-teal" />
            <span className="text-sm text-trust-navy/60">مواعيد هذا الأسبوع (الأحد–السبت)</span>
          </div>
          <p className="text-3xl font-bold text-trust-navy">{data?.weekCount || 0}</p>
        </div>
        <div className="glass-card p-6 glow-teal">
          <div className="flex items-center gap-3 mb-2">
            <TrendingUp className="w-5 h-5 text-clinical-blue" />
            <span className="text-sm text-trust-navy/60">مواعيد اليوم</span>
          </div>
          <p className="text-3xl font-bold text-trust-navy">{data?.todayAppointments?.length || 0}</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="glass-card p-6 glow-teal">
          <h2 className="font-bold text-trust-navy mb-4 flex items-center gap-2">
            <Calendar className="w-5 h-5 text-medical-teal" /> مواعيد اليوم
          </h2>
          {data?.todayAppointments?.length ? (
            <div className="space-y-3">
              {data.todayAppointments.map((a: Appointment) => (
                <div key={a._id} className="flex items-center justify-between p-3 rounded-xl bg-clinic-sky/30 text-sm">
                  <div>
                    <p className="font-semibold">{(a.patient as User)?.fullName}</p>
                    <p className="text-trust-navy/50">{(a.service as Service)?.name} — {(a.dentist as Dentist)?.fullName}</p>
                  </div>
                  <div className="text-end">
                    <p>{formatTimeArabic(a.startTime)}</p>
                    <span className={cn('text-xs px-2 py-0.5 rounded-full', APPOINTMENT_STATUS[a.status]?.color)}>
                      {APPOINTMENT_STATUS[a.status]?.label}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-trust-navy/50 text-sm">لا توجد مواعيد اليوم</p>
          )}
        </div>

        <div className="glass-card p-6 glow-teal">
          <h2 className="font-bold text-trust-navy mb-4 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-clinical-blue" /> أكثر الخدمات طلباً هذا الأسبوع
          </h2>
          {data?.topServices?.length ? (
            <div className="space-y-3">
              {data.topServices.map((s: { name: string; count: number }, i: number) => (
                <div key={s.name} className="flex items-center justify-between p-3 rounded-xl bg-clinic-sky/30 text-sm">
                  <span className="font-medium">{i + 1}. {s.name}</span>
                  <span className="text-medical-teal font-bold">{s.count}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-trust-navy/50 text-sm">لا توجد بيانات</p>
          )}
        </div>
      </div>
    </PageTransition>
  );
}
