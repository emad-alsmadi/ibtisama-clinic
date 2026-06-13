import { Router } from 'express';
import { getDbStatus } from '../config/db.js';

const router = Router();

router.get('/', (_req, res) => {
  res.json({ ok: true, db: getDbStatus() });
});

export default router;
