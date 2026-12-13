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
import { validate } from '../middlewares/validate.js';
import { dentists } from '../validation/schemas.js';
import { idParams } from '../validation/common.js';

const router = Router();

router.get('/', validate(dentists.list), getDentists);
router.get('/admin/all', authenticate, authorize('dentists:write'), getAllDentistsAdmin);
router.get('/:id/availability', validate({ params: idParams, ...dentists.availability }), getDentistAvailability);
router.get('/:id', validate({ params: idParams }), getDentistById);
router.post('/', authenticate, authorize('dentists:write'), validate(dentists.write), createDentist);
router.put('/:id', authenticate, authorize('dentists:write'), validate({ params: idParams, ...dentists.write }), updateDentist);
router.delete('/:id', authenticate, authorize('dentists:write'), validate({ params: idParams }), deleteDentist);

export default router;
