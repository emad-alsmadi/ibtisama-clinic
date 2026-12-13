import mongoose from 'mongoose';
import { config } from './env.js';

export async function connectDB() {
  await mongoose.connect(config().mongoUri);
  console.log('✓ MongoDB متصل');
}

export function getDbStatus() {
  return mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
}
