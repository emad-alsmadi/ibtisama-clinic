import mongoose from 'mongoose';
import { config } from './env.js';

// Set once, before any model is queried. db.js is imported by app.js, so tests get the same settings.
// sanitizeFilter: a request value such as {"$regex": "^a"} is matched as a literal, never run as an
// operator (SEC-03). Operators the code means to use are wrapped in mongoose.trusted().
// Mongoose 8.24 does not apply it to countDocuments(), so request values must still reach
// filters as plain strings: app.js uses the simple query parser and bodies go through Joi.
mongoose.set('sanitizeFilter', true);
// Update queries enforce the schema's validators, as save() does (DB-04).
mongoose.set('runValidators', true);

export async function connectDB() {
  await mongoose.connect(config().mongoUri);
  console.log('✓ MongoDB متصل');
}

export function getDbStatus() {
  return mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
}
