import { Router } from 'express';
import {
  getDentists,
  getDentistById,
  getDentistAvailability,
  createDentist,
  updateDentist,
  deleteDentist,
  getAllDentistsAdmin,
} from '../controllers/dentistController.js';
import { authenticate, authorize } from '../middlewares/auth.js';

const router = Router();

router.get('/', getDentists);
router.get('/admin/all', authenticate, authorize('dentists:write'), getAllDentistsAdmin);
router.get('/:id/availability', getDentistAvailability);
router.get('/:id', getDentistById);
router.post('/', authenticate, authorize('dentists:write'), createDentist);
router.put('/:id', authenticate, authorize('dentists:write'), updateDentist);
router.delete('/:id', authenticate, authorize('dentists:write'), deleteDentist);

export default router;
