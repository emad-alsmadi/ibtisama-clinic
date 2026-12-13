import { Router } from 'express';
import {
  getServices,
  getServiceById,
  createService,
  updateService,
  deleteService,
  getAllServicesAdmin,
} from '../controllers/serviceController.js';
import { authenticate, authorize } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { services } from '../validation/schemas.js';
import { idParams } from '../validation/common.js';

const router = Router();

router.get('/', validate(services.list), getServices);
router.get('/admin/all', authenticate, authorize('services:write'), validate(services.adminList), getAllServicesAdmin);
router.get('/:id', validate({ params: idParams }), getServiceById);
router.post('/', authenticate, authorize('services:write'), validate(services.write), createService);
router.put('/:id', authenticate, authorize('services:write'), validate({ params: idParams, ...services.write }), updateService);
router.delete('/:id', authenticate, authorize('services:write'), validate({ params: idParams }), deleteService);

export default router;
