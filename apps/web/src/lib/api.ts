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

/**
 * An API failure, as the server described it (RFC 9457 problem details): `code` is stable and
 * meant for branching (e.g. 'slot_taken'), `message` is Arabic text to show, `requestId` is what
 * support needs to find the request in the logs.
 */
export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number | undefined,
    readonly code: string | undefined,
    readonly requestId: string | undefined,
    readonly errors: { in: string; field: string; message: string }[] = [],
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

interface ProblemBody {
  message?: string;
  detail?: string;
  code?: string;
  requestId?: string;
  errors?: { in: string; field: string; message: string }[];
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const body: ProblemBody | undefined = error.response?.data;
    const status: number | undefined = error.response?.status;
    let message = body?.message || body?.detail || (status ? 'حدث خطأ غير متوقع' : 'تعذّر الاتصال بالخادم');
    // For server faults, give the user a reference they can quote to the clinic.
    if (status && status >= 500 && body?.requestId) message += ` (رقم المرجع: ${body.requestId.slice(0, 8)})`;
    return Promise.reject(new ApiRequestError(message, status, body?.code, body?.requestId, body?.errors));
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
