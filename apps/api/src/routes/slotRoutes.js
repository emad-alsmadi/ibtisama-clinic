import { Router } from 'express';
import { getAvailableSlots } from '../controllers/appointmentController.js';
import { validate } from '../middlewares/validate.js';
import { appointments } from '../validation/schemas.js';

const router = Router();

router.get('/available', validate(appointments.slots), getAvailableSlots);

export default router;
