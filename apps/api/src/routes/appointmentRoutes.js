import { Router } from 'express';
import {
  createAppointment,
  createAdminAppointment,
  getMyAppointments,
  getAppointmentById,
  getAllAppointments,
  cancelAppointment,
  confirmAppointment,
  completeAppointment,
  getDashboardStats,
  getAvailableSlots,
  getPatients,
  updatePatientNotes,
  getUsers,
} from '../controllers/appointmentController.js';
import { authenticate, authorize, requireRole } from '../middlewares/auth.js';

const router = Router();

router.get('/slots/available', getAvailableSlots);

router.get('/dashboard', authenticate, authorize('appointments:manage'), getDashboardStats);
router.get('/patients', authenticate, authorize('users:read'), getPatients);
router.patch('/patients/:id/notes', authenticate, authorize('patients:notes:write'), updatePatientNotes);
router.get('/users/all', authenticate, requireRole('admin'), getUsers);

router.post('/', authenticate, authorize('appointments:write'), createAppointment);
router.post('/admin', authenticate, authorize('appointments:manage'), createAdminAppointment);
router.get('/my', authenticate, getMyAppointments);
router.get('/', authenticate, authorize('appointments:manage'), getAllAppointments);
router.get('/:id', authenticate, getAppointmentById);
router.patch('/:id/cancel', authenticate, cancelAppointment);
router.patch('/:id/confirm', authenticate, authorize('appointments:manage'), confirmAppointment);
router.patch('/:id/complete', authenticate, authorize('appointments:manage'), completeAppointment);

export default router;
