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
  webServer: {
    // The real Worker with the built site, so response headers are tested too.
    command: `npm run build && npx wrangler dev --port ${PORT} --cwd apps/worker`,
    cwd: '..',
    url: `http://localhost:${PORT}`,
    timeout: 60_000,
    reuseExistingServer: false,
  },
});
