'use client';

import { useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { AuthGuard } from '@/components/auth/AuthGuard';
import { PageTransition } from '@/components/ui/PageTransition';
import { Stepper } from '@/components/booking/Stepper';
import { SlotPicker } from '@/components/booking/SlotPicker';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { useServices } from '@/hooks/services/useServices';
import { useDentists } from '@/hooks/dentists/useDentists';
import { useAvailableSlots, useCreateAppointment } from '@/hooks/appointments/useAppointments';
import { useToast } from '@/providers/ToastProvider';
import { formatArabicDate, formatTimeArabic, getMinDate } from '@/lib/utils';
import { cn } from '@/lib/utils';
import { ApiRequestError, type Service, type Dentist } from '@/lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ChevronLeft, CheckCircle } from 'lucide-react';

function BookingWizard() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [step, setStep] = useState(1);
  // ?service= and ?dentist= only seed the first render; after that the wizard owns the choice.
  const [serviceId, setServiceId] = useState(searchParams.get('service') || '');
  const [chosenDentistId, setDentistId] = useState(searchParams.get('dentist') || '');
  const [date, setDate] = useState('');
  const [chosenStartTime, setStartTime] = useState('');
  const [notes, setNotes] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [success, setSuccess] = useState(false);

  const { data: servicesData } = useServices();
  const { data: dentistsData } = useDentists({ serviceId: serviceId || undefined });
  const createAppointment = useCreateAppointment();

  const selectedService = servicesData?.services?.find((s) => s._id === serviceId);
  // A dentist counts as chosen only while they offer the chosen service: a ?dentist= link or an
  // earlier pick no longer applies after switching to a service they do not offer (BUG-06).
  const selectedDentist = dentistsData?.dentists?.find((d) => d._id === chosenDentistId);
  const dentistId = selectedDentist ? chosenDentistId : '';

  const { data: slots, isLoading: slotsLoading } = useAvailableSlots(dentistId, date, serviceId);
  // Likewise, a picked time counts only while it is an available slot for the current choice.
  const startTime = slots?.some((s) => s.startTime === chosenStartTime && s.available) ? chosenStartTime : '';

  const handleConfirm = async () => {
    try {
      await createAppointment.mutateAsync({ dentistId, serviceId, date, startTime, notes });
      setShowConfirm(false);
      setSuccess(true);
      toast('تم حجز موعدك بنجاح!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'فشل الحجز', 'error');
      // Someone else took the slot (or it just passed): show fresh availability and let the
      // patient pick another time.
      if (err instanceof ApiRequestError && ['slot_unavailable', 'slot_taken', 'slot_too_soon', 'slot_in_past'].includes(err.code ?? '')) {
        setShowConfirm(false);
        setStartTime('');
        setStep(3);
        queryClient.invalidateQueries({ queryKey: ['slots'] });
      }
    }
  };

  if (success) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="glass-card p-12 text-center max-w-lg mx-auto glow-teal"
      >
        <div className="w-20 h-20 rounded-full bg-clinic-mint flex items-center justify-center mx-auto mb-6">
          <CheckCircle className="w-10 h-10 text-medical-teal" />
        </div>
        <h2 className="text-2xl font-bold text-trust-navy mb-2">تم الحجز بنجاح!</h2>
        <p className="text-trust-navy/60 mb-6">ستصلك رسالة تأكيد على بريدك الإلكتروني</p>
        <button
          onClick={() => router.push('/appointments')}
          className="px-6 py-3 bg-medical-teal text-white rounded-xl font-semibold"
        >
          عرض مواعيدي
        </button>
      </motion.div>
    );
  }

  return (
    <PageTransition>
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-trust-navy mb-2">احجز موعداً</h1>
        <p className="text-trust-navy/60">اتبع الخطوات لإتمام حجزك</p>
      </div>

      <Stepper current={step} />

      <div className="glass-card p-6 sm:p-8 max-w-2xl mx-auto glow-teal">
        <AnimatePresence mode="wait">
          {step === 1 && (
            <motion.div key="step1" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <h2 className="text-xl font-bold text-trust-navy mb-4">اختر الخدمة</h2>
              <div className="grid gap-3">
                {servicesData?.services?.map((s: Service) => (
                  <button
                    key={s._id}
                    onClick={() => setServiceId(s._id)}
                    className={cn(
                      'p-4 rounded-xl border text-start transition-all',
                      serviceId === s._id ? 'border-medical-teal bg-clinic-mint/50' : 'border-border-soft hover:bg-clinic-sky/30'
                    )}
                  >
                    <span className="font-semibold text-trust-navy">{s.name}</span>
                    <span className="block text-sm text-trust-navy/50">{s.durationMinutes} دقيقة — يبدأ من {s.priceEstimate} ر.س</span>
                  </button>
                ))}
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div key="step2" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <h2 className="text-xl font-bold text-trust-navy mb-4">اختر الطبيب</h2>
              <div className="grid gap-3">
                {dentistsData?.dentists?.map((d: Dentist) => (
                  <button
                    key={d._id}
                    onClick={() => setDentistId(d._id)}
                    className={cn(
                      'p-4 rounded-xl border text-start transition-all flex items-center gap-4',
                      dentistId === d._id ? 'border-medical-teal bg-clinic-mint/50' : 'border-border-soft hover:bg-clinic-sky/30'
                    )}
                  >
                    <div className="w-12 h-12 rounded-full bg-medical-teal/10 flex items-center justify-center text-lg">🦷</div>
                    <div>
                      <span className="font-semibold text-trust-navy block">{d.fullName}</span>
                      <span className="text-sm text-trust-navy/50">{d.specialty}</span>
                    </div>
                  </button>
                ))}
              </div>
            </motion.div>
          )}

          {step === 3 && (
            <motion.div key="step3" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <h2 className="text-xl font-bold text-trust-navy mb-4">اختر التاريخ والوقت</h2>
              <input
                type="date"
                min={getMinDate()}
                value={date}
                onChange={(e) => { setDate(e.target.value); setStartTime(''); }}
                className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 mb-6 focus:outline-none focus:ring-2 focus:ring-medical-teal/30"
              />
              {date && (
                <SlotPicker slots={slots || []} selected={startTime} onSelect={setStartTime} loading={slotsLoading} />
              )}
            </motion.div>
          )}

          {step === 4 && (
            <motion.div key="step4" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <h2 className="text-xl font-bold text-trust-navy mb-4">تأكيد الحجز</h2>
              <div className="bg-clinic-sky/30 rounded-xl p-5 mb-4 space-y-2 text-sm">
                <p><span className="text-trust-navy/50">الخدمة:</span> <strong>{selectedService?.name}</strong></p>
                <p><span className="text-trust-navy/50">الطبيب:</span> <strong>{selectedDentist?.fullName}</strong></p>
                <p><span className="text-trust-navy/50">التاريخ:</span> <strong>{formatArabicDate(date)}</strong></p>
                <p><span className="text-trust-navy/50">الوقت:</span> <strong>{formatTimeArabic(startTime)}</strong></p>
              </div>
              <textarea
                placeholder="ملاحظات اختيارية..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                className="w-full px-4 py-3 rounded-xl border border-border-soft bg-white/70 focus:outline-none focus:ring-2 focus:ring-medical-teal/30"
              />
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex justify-between mt-8 pt-6 border-t border-border-soft/30">
          {step > 1 ? (
            <button onClick={() => setStep(step - 1)} className="flex items-center gap-1 px-4 py-2 text-trust-navy/70 hover:bg-clinic-sky/50 rounded-xl">
              <ChevronRight className="w-4 h-4" /> السابق
            </button>
          ) : <div />}

          {step < 4 ? (
            <button
              onClick={() => setStep(step + 1)}
              disabled={
                (step === 1 && !serviceId) ||
                (step === 2 && !dentistId) ||
                (step === 3 && (!date || !startTime))
              }
              className="flex items-center gap-1 px-6 py-2.5 bg-medical-teal text-white rounded-xl font-semibold disabled:opacity-40 glow-teal"
            >
              التالي <ChevronLeft className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={() => setShowConfirm(true)}
              className="px-6 py-2.5 bg-medical-teal text-white rounded-xl font-semibold glow-teal"
            >
              تأكيد الحجز
            </button>
          )}
        </div>
      </div>

      <ConfirmModal
        open={showConfirm}
        title="تأكيد الحجز"
        message={
          showConfirm
            ? `هل تريد تأكيد حجز ${selectedService?.name} مع ${selectedDentist?.fullName} في ${formatArabicDate(date)} الساعة ${formatTimeArabic(startTime)}؟`
            : ''
        }
        loading={createAppointment.isPending}
        onConfirm={handleConfirm}
        onCancel={() => setShowConfirm(false)}
      />
    </PageTransition>
  );
}

export default function BookPage() {
  return (
    <AuthGuard>
      <Suspense fallback={<div className="h-96 animate-pulse bg-clinic-sky/50 rounded-2xl" />}>
        <BookingWizard />
      </Suspense>
    </AuthGuard>
  );
}
