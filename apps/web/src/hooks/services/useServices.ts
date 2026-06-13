import { useQuery } from '@tanstack/react-query';
import { api, type Service } from '@/lib/api';

interface ServicesResponse {
  services: Service[];
  total: number;
  page: number;
  pages: number;
}

export function useServices(params?: { category?: string; q?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: ['services', params],
    queryFn: async () => {
      const { data } = await api.get<{ data: ServicesResponse }>('/services', { params });
      return data.data;
    },
  });
}

export function useService(id: string) {
  return useQuery({
    queryKey: ['service', id],
    queryFn: async () => {
      const { data } = await api.get<{ data: Service }>(`/services/${id}`);
      return data.data;
    },
    enabled: !!id,
  });
}

export function useServicesAdmin() {
  return useQuery({
    queryKey: ['services-admin'],
    queryFn: async () => {
      const { data } = await api.get<{ data: Service[] }>('/services/admin/all');
      return data.data;
    },
  });
}
