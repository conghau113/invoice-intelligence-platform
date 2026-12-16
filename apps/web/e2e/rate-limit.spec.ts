import type { Page } from '@playwright/test';
import { login } from './support/login';
import { expect, test } from './support/test';

/**
 * The suite refills the rate limit buckets before each test (support/test.ts). These two tests, in
 * this order, hold both halves of that: the limiter is on with its real limit, and what one test
 * spent does not reach the next.
 */
const status = async (page: Page) =>
  (await page.request.get('/api/notifications?limit=1')).status();

test.describe.serial('rate limit budget', () => {
  test('one test that asks for more than a user may is refused', async ({ page }) => {
    await login(page, 'accountant');
    // 120 tokens and 2 more a second: 200 at once cannot all pass.
    const answers = await Promise.all(Array.from({ length: 200 }, () => status(page)));
    expect(answers).toContain(429);
    expect(answers).toContain(200);
  });

  test('the next test starts with a full budget', async ({ page }) => {
    await login(page, 'accountant');
    // More than the first test left and the sign-in gave back in between.
    const answers = await Promise.all(Array.from({ length: 70 }, () => status(page)));
    expect(answers.filter((s) => s !== 200)).toEqual([]);
  });
});
