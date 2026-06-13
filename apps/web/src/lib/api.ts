import axios from 'axios';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

export const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const message = error.response?.data?.message || 'حدث خطأ غير متوقع';
    return Promise.reject(new Error(message));
  }
);

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export type Role = 'patient' | 'receptionist' | 'admin';

export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  roles: Role[];
  dateOfBirth?: string;
  medicalNotes?: string;
  createdAt?: string;
}

export interface Service {
  _id: string;
  name: string;
  slug: string;
  description: string;
  durationMinutes: number;
  priceEstimate: number;
  icon: string;
  category: string;
  isActive: boolean;
}

export interface Dentist {
  _id: string;
  fullName: string;
  specialty: string;
  bio: string;
  avatarUrl: string;
  yearsExperience: number;
  rating: number;
  isActive: boolean;
  workingDays?: WorkingDay[];
  services?: Service[] | string[];
}

export interface WorkingDay {
  day: number;
  startTime: string;
  endTime: string;
  slotMinutes: number;
}

export interface Slot {
  startTime: string;
  endTime: string;
  available: boolean;
}

export interface Appointment {
  _id: string;
  patient: User | string;
  dentist: Dentist | string;
  service: Service | string;
  date: string;
  startTime: string;
  endTime: string;
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
  notes?: string;
  adminNotes?: string;
  cancellationReason?: string;
  confirmedAt?: string;
  cancelledAt?: string;
  createdAt?: string;
}
