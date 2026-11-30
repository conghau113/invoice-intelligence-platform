import { defineConfig } from '@playwright/test';
import e2e from './playwright.config';

/**
 * Demo data and demo script (T7.7), run by hand, never in CI.
 *
 * - `pnpm demo:seed`: fills the demo tenants on the dev stack (real model, see demo/seed-demo.spec.ts).
 * - `pnpm demo:check`: walks docs/interview/demo-script.md on the production stack. DEMO_BASE_URL is
 *   its public address; the local rehearsal serves https://invoice.localhost with Caddy's own CA,
 *   hence `ignoreHTTPSErrors`.
 *
 * No global setup: it probes the dev ports, which the production stack does not expose.
 */
export default defineConfig({
  ...e2e,
  testDir: './demo',
  testMatch: '**/*.spec.ts',
  globalSetup: undefined,
  retries: 0,
  reporter: 'list',
  use: {
    ...e2e.use,
    baseURL: process.env.DEMO_BASE_URL ?? 'http://localhost:3000',
    ignoreHTTPSErrors: true,
    // Off: a trace would keep the typed demo password and the session cookie on disk.
    trace: 'off',
  },
});
