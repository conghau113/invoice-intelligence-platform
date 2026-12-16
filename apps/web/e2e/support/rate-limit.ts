import { Redis } from 'ioredis';

const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6380';
// Every bucket of the API's limiter (apps/api/src/modules/rate-limit/domain/bucket-keys.ts).
const BUCKETS = 'rl:v1:*';

/** This suite deletes keys, so it only ever talks to the dev or CI Redis on this machine. */
export function connectLocalRedis(): Redis {
  const { hostname } = new URL(REDIS_URL);
  if (hostname !== 'localhost' && hostname !== '127.0.0.1')
    throw new Error(
      `E2E resets rate limit buckets and only accepts a local Redis, not ${hostname}`,
    );
  return new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
}

async function bucketKeys(redis: Redis): Promise<string[]> {
  const keys: string[] = [];
  for await (const batch of redis.scanStream({ match: BUCKETS, count: 1000 }))
    keys.push(...(batch as string[]));
  return keys;
}

/** A missing bucket counts as full, so deleting the keys gives every user a full budget. */
export async function refillBuckets(redis: Redis): Promise<void> {
  const keys = await bucketKeys(redis);
  if (keys.length > 0) await redis.unlink(...keys);
}

/** Fewest tokens left in any one user's `read` bucket; undefined when no request was counted. */
export async function lowestReadBudget(redis: Redis): Promise<number | undefined> {
  const keys = (await bucketKeys(redis)).filter((k) => /:u:[^:]+:read$/.test(k));
  const left = await Promise.all(keys.map((k) => redis.hget(k, 'tokens')));
  const numbers = left.filter((v): v is string => v !== null).map(Number);
  return numbers.length > 0 ? Math.floor(Math.min(...numbers)) : undefined;
}
