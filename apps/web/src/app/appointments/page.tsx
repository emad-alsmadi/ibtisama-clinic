'use client';

import { useState } from 'react';
import { AuthGuard } from '@/components/auth/AuthGuard';
import { PageTransition } from '@/components/ui/PageTransition';
import { AppointmentCard } from '@/components/cards/AppointmentCard';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { useMyAppointments, useCancelAppointment } from '@/hooks/appointments/useAppointments';
import { useToast } from '@/providers/ToastProvider';
import { cn } from '@/lib/utils';

export default function AppointmentsPage() {
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [cancelId, setCancelId] = useState<string | null>(null);
  const { toast } = useToast();

  const { data: upcoming, isLoading: loadingUpcoming } = useMyAppointments(true);
  const { data: past, isLoading: loadingPast } = useMyAppointments(false);
  const cancelMutation = useCancelAppointment();

  const appointments = tab === 'upcoming' ? upcoming : past;
  const isLoading = tab === 'upcoming' ? loadingUpcoming : loadingPast;

  const handleCancel = async () => {
    if (!cancelId) return;
    try {
      await cancelMutation.mutateAsync({ id: cancelId });
      toast('تم إلغاء الموعد', 'success');
      setCancelId(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'فشل الإلغاء', 'error');
    }
  };

  return (
    <AuthGuard>
      <PageTransition>
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-trust-navy mb-2">مواعيدي</h1>
          <p className="text-trust-navy/60">إدارة مواعيدك الطبية</p>
        </div>

        <div className="flex gap-2 mb-6">
          {(['upcoming', 'past'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                'px-4 py-2 rounded-xl text-sm font-medium transition-colors',
                tab === t ? 'bg-medical-teal text-white' : 'bg-white/70 text-trust-navy/70 hover:bg-clinic-sky'
              )}
            >
              {t === 'upcoming' ? 'القادمة' : 'السابقة'}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="space-y-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-32 rounded-2xl bg-clinic-sky/50 animate-pulse" />
            ))}
          </div>
        ) : appointments?.length ? (
          <div className="space-y-4">
            {appointments.map((a) => (
              <AppointmentCard
                key={a._id}
                appointment={a}
                showActions={tab === 'upcoming'}
                onCancel={setCancelId}
              />
            ))}
          </div>
        ) : (
          <div className="glass-card p-12 text-center text-trust-navy/50">
            {tab === 'upcoming' ? 'لا توجد مواعيد قادمة' : 'لا توجد مواعيد سابقة'}
          </div>
        )}

        <ConfirmModal
          open={!!cancelId}
          title="إلغاء الموعد"
          message="هل أنت متأكد من إلغاء هذا الموعد؟ لا يمكن التراجع عن هذا الإجراء."
          confirmLabel="نعم، إلغاء"
          loading={cancelMutation.isPending}
          onConfirm={handleCancel}
          onCancel={() => setCancelId(null)}
        />
      </PageTransition>
    </AuthGuard>
  );
}
