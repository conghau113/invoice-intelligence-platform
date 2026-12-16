import { test as base } from '@playwright/test';
import type { Redis } from 'ioredis';
import { connectLocalRedis, lowestReadBudget, refillBuckets } from './rate-limit';

export { expect } from '@playwright/test';

/** Below this many of the 120 tokens, a test is close to being refused: say so in the log. */
const LOW_BUDGET = 30;

/**
 * The suite signs in as the same few people from one test to the next, faster than a person could
 * work, so their rate limit budget (ADR 0012) ran dry halfway and random tests met a 429. Each test
 * now starts with full buckets, as if its user had been away for a minute. The limiter itself stays
 * on with its real limits: one test that asks for more than a user may is still refused.
 */
export const test = base.extend<{ freshRateLimit: void }, { redis: Redis }>({
  redis: [
    async ({}, use) => {
      const redis = connectLocalRedis();
      await use(redis);
      redis.disconnect();
    },
    { scope: 'worker' },
  ],
  freshRateLimit: [
    async ({ redis }, use, testInfo) => {
      await refillBuckets(redis);
      await use();
      const left = await lowestReadBudget(redis);
      if (left === undefined) return;
      testInfo.annotations.push({ type: 'read budget left', description: String(left) });
      if (left < LOW_BUDGET)
        console.warn(`read budget: ${left} of 120 left after "${testInfo.title}"`);
    },
    { auto: true },
  ],
});
