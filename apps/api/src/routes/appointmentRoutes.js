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
import { validate } from '../middlewares/validate.js';
import { appointments } from '../validation/schemas.js';
import { emptyBody, idParams } from '../validation/common.js';

const router = Router();

router.get('/slots/available', validate(appointments.slots), getAvailableSlots);

router.get('/dashboard', authenticate, authorize('appointments:manage'), getDashboardStats);
router.get('/patients', authenticate, authorize('users:read'), getPatients);
router.patch('/patients/:id/notes', authenticate, authorize('patients:notes:write'), validate({ params: idParams, ...appointments.staffNotes }), updatePatientNotes);
router.get('/users/all', authenticate, requireRole('admin'), getUsers);

router.post('/', authenticate, authorize('appointments:write'), validate(appointments.create), createAppointment);
router.post('/admin', authenticate, authorize('appointments:manage'), validate(appointments.createByStaff), createAdminAppointment);
router.get('/my', authenticate, validate(appointments.mine), getMyAppointments);
router.get('/', authenticate, authorize('appointments:manage'), validate(appointments.list), getAllAppointments);
router.get('/:id', authenticate, validate({ params: idParams }), getAppointmentById);
router.patch('/:id/cancel', authenticate, validate({ params: idParams, ...appointments.cancel }), cancelAppointment);
router.patch('/:id/confirm', authenticate, authorize('appointments:manage'), validate({ params: idParams, body: emptyBody }), confirmAppointment);
router.patch('/:id/complete', authenticate, authorize('appointments:manage'), validate({ params: idParams, body: emptyBody }), completeAppointment);

export default router;
