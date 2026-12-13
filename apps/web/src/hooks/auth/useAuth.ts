'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type User } from '@/lib/api';

export function useProfile() {
  return useQuery({
    queryKey: ['profile'],
    queryFn: async () => {
      const { data } = await api.get<{ data: User }>('/auth/profile');
      return data.data;
    },
    enabled: typeof window !== 'undefined' && !!localStorage.getItem('token'),
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<User>) => {
      const { data } = await api.put<{ data: User }>('/auth/profile', payload);
      return data.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: async (email: string) => {
      await api.post('/password/forgot-password', { email });
    },
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: async ({ token, password }: { token: string; password: string }) => {
      // The token goes in the body, never in a URL that servers and proxies log.
      await api.post('/password/reset-password', { token, password });
    },
  });
}
