import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config/env.js';
import { requestLogging } from './middlewares/requestId.js';
import './config/db.js';
import { errorHandler, notFound } from './middlewares/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import passwordRoutes from './routes/passwordRoutes.js';
import serviceRoutes from './routes/serviceRoutes.js';
import dentistRoutes from './routes/dentistRoutes.js';
import appointmentRoutes from './routes/appointmentRoutes.js';
import slotRoutes from './routes/slotRoutes.js';
import healthRoutes from './routes/healthRoutes.js';

/**
 * Builds the Express application without connecting to the database or opening a socket,
 * so tests can drive it with Supertest and server.js only adds the process lifecycle.
 */
export function createApp() {
  const app = express();
  // Plain key=value query strings only: `?category[$ne]=x` stays a key named "category[$ne]"
  // instead of becoming an object that reaches a Mongo filter (SEC-03).
  app.set('query parser', 'simple');

  app.use(requestLogging);

  app.use(
    cors({
      origin: config().clientUrl,
      credentials: true,
    })
  );
  app.use(express.json());
  app.use(cookieParser());

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/password', passwordRoutes);
  app.use('/api/services', serviceRoutes);
  app.use('/api/dentists', dentistRoutes);
  app.use('/api/appointments', appointmentRoutes);
  app.use('/api/slots', slotRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
