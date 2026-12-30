import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const PORT = 8788;

// All tests share one address and would trip the production request limit.
// Test processes load this file too, and writing again would restart Wrangler.
if (process.env.TEST_WORKER_INDEX === undefined) {
  const worker = new URL('../apps/worker/', import.meta.url);
  const config = readFileSync(new URL('wrangler.jsonc', worker), 'utf8');
  const relaxed = config.replace('"limit": 60', '"limit": 100000');
  if (relaxed === config) throw new Error('The request limit moved; update this file.');
  writeFileSync(new URL('wrangler.e2e.jsonc', worker), relaxed);
}

export default defineConfig({
  testDir: '.',
  timeout: 45_000,
  // Transfers compete for CPU, so parallel runs would only add noise.
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' }, testIgnore: 'room.spec.ts' },
  ],
  // The same two parts as in production, so routing and headers are tested too.
  webServer: [
    {
      command: `npx wrangler dev --config wrangler.e2e.jsonc --port ${PORT + 1}`,
      cwd: '../apps/worker',
      port: PORT + 1,
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: `npm run build && npx wrangler pages dev --port ${PORT}`,
      cwd: '../apps/web',
      url: `http://localhost:${PORT}/api/health`,
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
  // Fail fast when the two parts cannot talk to each other.
  maxFailures: process.env.CI ? 0 : 3,
});
