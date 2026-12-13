import { Router } from 'express';
import { forgotPassword, resetPassword, legacyResetLink } from '../controllers/authController.js';

const router = Router();

router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
// Links from before P0-03 carried userId/token in the path; those tokens can no longer be valid.
router.post('/reset-password/:userId/:token', legacyResetLink);

export default router;
