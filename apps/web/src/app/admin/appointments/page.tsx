'use client';

import { useState } from 'react';
import { PageTransition } from '@/components/ui/PageTransition';
import { useAdminAppointments, useConfirmAppointment, useCompleteAppointment } from '@/hooks/appointments/useAppointments';
import { useDentistsAdmin } from '@/hooks/dentists/useDentists';
import { useToast } from '@/providers/ToastProvider';
import { APPOINTMENT_STATUS } from '@/lib/validation';
import { formatArabicDate, formatTimeArabic, cn } from '@/lib/utils';
import type { Appointment, Dentist, Service, User } from '@/lib/api';
import { Check, X } from 'lucide-react';

export default function AdminAppointmentsPage() {
  const [date, setDate] = useState('');
  const [status, setStatus] = useState('');
  const [dentist, setDentist] = useState('');

  const { data: appointments, isLoading } = useAdminAppointments({
    date: date || undefined,
    status: status || undefined,
    dentist: dentist || undefined,
  });
  const { data: dentists } = useDentistsAdmin();
  const confirmMutation = useConfirmAppointment();
  const completeMutation = useCompleteAppointment();
  const { toast } = useToast();

  const handleConfirm = async (id: string) => {
    try {
      await confirmMutation.mutateAsync(id);
      toast('تم تأكيد الموعد', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'فشل', 'error');
    }
  };

  const handleComplete = async (id: string) => {
    try {
      await completeMutation.mutateAsync(id);
      toast('تم إكمال الموعد', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'فشل', 'error');
    }
  };

  return (
    <PageTransition>
      <h1 className="text-2xl font-bold text-trust-navy mb-6">إدارة المواعيد</h1>

      <div className="flex flex-wrap gap-3 mb-6">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="px-3 py-2 rounded-xl border border-border-soft bg-white/70 text-sm" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="px-3 py-2 rounded-xl border border-border-soft bg-white/70 text-sm">
          <option value="">كل الحالات</option>
          {Object.entries(APPOINTMENT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
        <select value={dentist} onChange={(e) => setDentist(e.target.value)} className="px-3 py-2 rounded-xl border border-border-soft bg-white/70 text-sm">
          <option value="">كل الأطباء</option>
          {dentists?.map((d) => (
            <option key={d._id} value={d._id}>{d.fullName}</option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <div className="h-64 animate-pulse bg-clinic-sky/50 rounded-2xl" />
      ) : (
        <div className="glass-card overflow-hidden glow-teal">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border-soft/30 bg-clinic-sky/20">
                  <th className="text-start p-3 font-semibold">المريض</th>
                  <th className="text-start p-3 font-semibold">الخدمة</th>
                  <th className="text-start p-3 font-semibold">الطبيب</th>
                  <th className="text-start p-3 font-semibold">التاريخ</th>
                  <th className="text-start p-3 font-semibold">الوقت</th>
                  <th className="text-start p-3 font-semibold">الحالة</th>
                  <th className="text-start p-3 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {appointments?.map((a: Appointment) => (
                  <tr key={a._id} className="border-b border-border-soft/20 hover:bg-clinic-sky/10">
                    <td className="p-3">{(a.patient as User)?.fullName}</td>
                    <td className="p-3">{(a.service as Service)?.name}</td>
                    <td className="p-3">{(a.dentist as Dentist)?.fullName}</td>
                    <td className="p-3">{formatArabicDate(a.date, 'd MMM yyyy')}</td>
                    <td className="p-3">{formatTimeArabic(a.startTime)}</td>
                    <td className="p-3">
                      <span className={cn('text-xs px-2 py-0.5 rounded-full', APPOINTMENT_STATUS[a.status]?.color)}>
                        {APPOINTMENT_STATUS[a.status]?.label}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex gap-1">
                        {a.status === 'pending' && (
                          <button onClick={() => handleConfirm(a._id)} className="p-1.5 rounded-lg bg-clinic-mint text-medical-teal hover:bg-medical-teal hover:text-white" title="تأكيد">
                            <Check className="w-4 h-4" />
                          </button>
                        )}
                        {a.status === 'confirmed' && (
                          <button onClick={() => handleComplete(a._id)} className="p-1.5 rounded-lg bg-blue-50 text-clinical-blue hover:bg-clinical-blue hover:text-white" title="إكمال">
                            <Check className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!appointments?.length && <p className="text-center py-8 text-trust-navy/50">لا توجد مواعيد</p>}
        </div>
      )}
    </PageTransition>
  );
}
