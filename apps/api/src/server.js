// Must stay the first import: ES modules are evaluated before the importing module's body,
// so a later dotenv.config() call ran after every other module had already read process.env (BUG-08).
import 'dotenv/config';
import { config, ConfigError } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { logger } from './infra/logger.js';

async function start() {
  let settings;
  try {
    settings = config();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  try {
    await connectDB();
    createApp().listen(settings.port, () => {
      logger.info({ port: settings.port }, 'API listening');
    });
  } catch (err) {
    logger.fatal({ err }, 'API failed to start');
    process.exit(1);
  }
}

start();
