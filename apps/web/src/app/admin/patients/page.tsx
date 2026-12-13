'use client';

import { PageTransition } from '@/components/ui/PageTransition';
import { usePatients } from '@/hooks/appointments/useAppointments';

export default function AdminPatientsPage() {
  const { data: patients, isLoading } = usePatients();

  return (
    <PageTransition>
      <h1 className="text-2xl font-bold text-trust-navy mb-6">إدارة المرضى</h1>

      {isLoading ? (
        <div className="h-64 animate-pulse bg-clinic-sky/50 rounded-2xl" />
      ) : (
        <div className="glass-card overflow-hidden glow-teal">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-soft/30 bg-clinic-sky/20">
                <th className="text-start p-3 font-semibold">الاسم</th>
                <th className="text-start p-3 font-semibold">البريد</th>
                <th className="text-start p-3 font-semibold">الهاتف</th>
                <th className="text-start p-3 font-semibold">ملاحظات المريض</th>
                <th className="text-start p-3 font-semibold">ملاحظات الطاقم</th>
              </tr>
            </thead>
            <tbody>
              {patients?.map((p) => (
                <tr key={p.id} className="border-b border-border-soft/20">
                  <td className="p-3 font-medium">{p.fullName}</td>
                  <td className="p-3 text-trust-navy/60">{p.email}</td>
                  <td className="p-3 text-trust-navy/60">{p.phone}</td>
                  <td className="p-3 text-trust-navy/50 text-xs">{p.medicalNotes || '—'}</td>
                  <td className="p-3 text-trust-navy/50 text-xs whitespace-pre-line">{p.staffNotes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!patients?.length && <p className="text-center py-8 text-trust-navy/50">لا يوجد مرضى</p>}
        </div>
      )}
    </PageTransition>
  );
}
