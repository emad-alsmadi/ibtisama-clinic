import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type Appointment, type Slot } from '@/lib/api';

export function useAvailableSlots(dentistId: string, date: string, serviceId: string) {
  return useQuery({
    queryKey: ['slots', dentistId, date, serviceId],
    queryFn: async () => {
      const { data } = await api.get<{ data: { slots: Slot[] } }>('/slots/available', {
        params: { dentistId, date, serviceId },
      });
      return data.data.slots;
    },
    enabled: !!dentistId && !!date && !!serviceId,
  });
}

export function useMyAppointments(upcoming?: boolean) {
  return useQuery({
    queryKey: ['my-appointments', upcoming],
    queryFn: async () => {
      const { data } = await api.get<{ data: Appointment[] }>('/appointments/my', {
        params: upcoming !== undefined ? { upcoming: String(upcoming) } : {},
      });
      return data.data;
    },
  });
}

export function useAppointment(id: string) {
  return useQuery({
    queryKey: ['appointment', id],
    queryFn: async () => {
      const { data } = await api.get<{ data: Appointment }>(`/appointments/${id}`);
      return data.data;
    },
    enabled: !!id,
  });
}

export function useCreateAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      dentistId: string;
      serviceId: string;
      date: string;
      startTime: string;
      notes?: string;
    }) => {
      const { data } = await api.post<{ data: Appointment }>('/appointments', payload);
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-appointments'] });
      qc.invalidateQueries({ queryKey: ['slots'] });
    },
  });
}

export function useCancelAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason?: string }) => {
      const { data } = await api.patch<{ data: Appointment }>(`/appointments/${id}/cancel`, { reason });
      return data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-appointments'] });
      // The cancelled slot is free again (BUG-17).
      qc.invalidateQueries({ queryKey: ['slots'] });
    },
  });
}

export function useAdminAppointments(params?: { date?: string; dentist?: string; status?: string }) {
  return useQuery({
    queryKey: ['admin-appointments', params],
    queryFn: async () => {
      const { data } = await api.get<{ data: Appointment[] }>('/appointments', { params });
      return data.data;
    },
  });
}

export function useDashboardStats() {
  return useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: async () => {
      const { data } = await api.get<{ data: {
        todayAppointments: Appointment[];
        /** Non-cancelled appointments dated in the clinic's current week (Sunday to Saturday). */
        weekCount: number;
        weekStart: string;
        weekEnd: string;
        topServices: { name: string; count: number }[];
      } }>('/appointments/dashboard');
      return data.data;
    },
  });
}

export function useConfirmAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.patch<{ data: Appointment }>(`/appointments/${id}/confirm`);
      return data.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-appointments'] }),
  });
}

export function useCompleteAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.patch<{ data: Appointment }>(`/appointments/${id}/complete`);
      return data.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-appointments'] }),
  });
}

export function useAdminBookAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      patientId: string;
      dentistId: string;
      serviceId: string;
      date: string;
      startTime: string;
      notes?: string;
      adminNotes?: string;
    }) => {
      const { data } = await api.post<{ data: Appointment }>('/appointments/admin', payload);
      return data.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-appointments'] }),
  });
}

export interface PatientSummary {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  /** Written by the patient on their profile. */
  medicalNotes?: string;
  /** Written by clinic staff; never shown to the patient. */
  staffNotes?: string;
}

export function usePatients() {
  return useQuery({
    queryKey: ['patients'],
    queryFn: async () => {
      const { data } = await api.get<{ data: PatientSummary[] }>('/appointments/patients');
      return data.data;
    },
  });
}
