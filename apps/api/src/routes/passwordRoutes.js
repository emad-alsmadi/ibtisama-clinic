import { Router } from 'express';
import { forgotPassword, resetPassword, legacyResetLink } from '../controllers/authController.js';
import { validate } from '../middlewares/validate.js';
import { auth, password } from '../validation/schemas.js';

const router = Router();

router.post('/forgot-password', validate(auth.forgotPassword), forgotPassword);
router.post('/reset-password', validate(password.reset), resetPassword);
// Links from before P0-03 carried userId/token in the path; those tokens can no longer be valid.
router.post('/reset-password/:userId/:token', legacyResetLink);

export default router;
