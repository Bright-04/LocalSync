import { defineConfig } from '@playwright/test';

const PORT = 8788;

export default defineConfig({
  testDir: '.',
  timeout: 45_000,
  // Transfers compete for CPU, so parallel runs would only add noise.
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' }, testIgnore: 'room.spec.ts' },
  ],
  // The same two parts as in production, so routing and headers are tested too.
  webServer: [
    {
      command: `npx wrangler dev --port ${PORT + 1}`,
      cwd: '../apps/worker',
      port: PORT + 1,
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: `npm run build && npx wrangler pages dev --port ${PORT}`,
      cwd: '../apps/web',
      url: `http://localhost:${PORT}`,
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
  // Fail fast when the two parts cannot talk to each other.
  maxFailures: process.env.CI ? 0 : 3,
});
