import dotenv from 'dotenv';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';

dotenv.config();

const PORT = process.env.PORT || 5000;

async function start() {
  try {
    await connectDB();
    createApp().listen(PORT, () => {
      console.log(`✓ الخادم يعمل على المنفذ ${PORT}`);
    });
  } catch (err) {
    console.error('فشل تشغيل الخادم:', err);
    process.exit(1);
  }
}

start();
