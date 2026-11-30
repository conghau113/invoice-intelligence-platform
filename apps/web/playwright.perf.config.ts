import { defineConfig } from '@playwright/test';
import e2e from './playwright.config';

/**
 * Core Web Vitals (T7.6): the same servers and prerequisites as the e2e suite (real Keycloak,
 * API, worker, AI with the fake LLM), a different folder, one test, no retry. A retry would turn
 * a slow page into a pass on its second try; the spec already takes the median of several runs.
 *
 * Locally the web must be a production build (`pnpm --filter web build && pnpm --filter web start`);
 * the spec refuses a dev server. In CI, E2E_START_SERVERS=1 starts the builds as for e2e.
 */
export default defineConfig({
  ...e2e,
  testDir: './perf',
  testMatch: '**/*.spec.ts',
  retries: 0,
  reporter: 'list',
  use: { ...e2e.use, trace: 'off' },
});
