import { useQuery } from '@tanstack/react-query';
import { api, type Dentist } from '@/lib/api';

interface DentistsResponse {
  dentists: Dentist[];
  total: number;
  page: number;
}

export function useDentists(params?: { specialty?: string; serviceId?: string; page?: number }) {
  return useQuery({
    queryKey: ['dentists', params],
    queryFn: async () => {
      const { data } = await api.get<{ data: DentistsResponse }>('/dentists', { params });
      return data.data;
    },
  });
}

export function useDentist(id: string) {
  return useQuery({
    queryKey: ['dentist', id],
    queryFn: async () => {
      const { data } = await api.get<{ data: Dentist }>(`/dentists/${id}`);
      return data.data;
    },
    enabled: !!id,
  });
}

export function useDentistsAdmin() {
  return useQuery({
    queryKey: ['dentists-admin'],
    queryFn: async () => {
      const { data } = await api.get<{ data: Dentist[] }>('/dentists/admin/all');
      return data.data;
    },
  });
}
