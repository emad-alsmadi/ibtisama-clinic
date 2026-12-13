import { Router } from 'express';
import {
  register,
  login,
  logout,
  getProfile,
  updateProfile,
} from '../controllers/authController.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { auth } from '../validation/schemas.js';

const router = Router();

router.post('/register', validate(auth.register), register);
router.post('/login', validate(auth.login), login);
router.post('/logout', logout);
router.get('/profile', authenticate, getProfile);
router.put('/profile', authenticate, validate(auth.updateProfile), updateProfile);

export default router;
