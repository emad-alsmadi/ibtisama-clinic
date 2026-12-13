import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.js'],
    globalSetup: ['./test/globalSetup.js'],
    // One in-memory replica set is shared by all files; each file uses its own database,
    // but running files one at a time keeps timing-sensitive tests (races, time zones) stable.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-only-secret-test-only-secret-0123456789',
      CLIENT_URL: 'http://localhost:3000',
      AUTO_CONFIRM: 'true',
      CANCEL_HOURS_BEFORE: '24',
    },
  },
});
