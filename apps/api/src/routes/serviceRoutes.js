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

const router = Router();

router.get('/', getServices);
router.get('/admin/all', authenticate, authorize('services:write'), getAllServicesAdmin);
router.get('/:id', getServiceById);
router.post('/', authenticate, authorize('services:write'), createService);
router.put('/:id', authenticate, authorize('services:write'), updateService);
router.delete('/:id', authenticate, authorize('services:write'), deleteService);

export default router;
