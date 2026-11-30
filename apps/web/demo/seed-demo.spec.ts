import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { login } from '../e2e/support/login';
import { groundTruth, newRunId, SEED_PLAN, seedFile, type SeedItem, type Tenant } from './plan';

/**
 * Fills the demo tenants through the real pipeline (T7.7): upload through the BFF as a person would,
 * wait for the worker, approve through the BFF. Run by hand against the dev stack with the real
 * model (`pnpm dev:stack`, then `pnpm demo:seed`); the PDFs and photos are read by Gemini (free
 * tier, synthetic data only), the approvals queue embeddings for Q&A. Then export the snapshot with
 * `--since` set to the time this prints first.
 *
 * Not part of CI or `pnpm test:e2e`: it calls a real model and writes about 60 documents.
 */

const WEB = 'http://localhost:3000';
/**
 * A run that stopped half way is finished by running again with DEMO_SEED_RUN=<the id it printed>:
 * the same bytes and the same Idempotency-Key replay the original uploads (24 h), and documents
 * already approved are left as they are.
 */
const RUN_ID = process.env.DEMO_SEED_RUN ?? newRunId();
/**
 * One deadline for the whole run, not one per document: the worker does not take jobs in upload
 * order, so the first document waited on may well be among the last processed. The dev worker
 * takes about one job every 12 s (LLM_RPM) and a vision call may take 30 s.
 */
const SETTLE_MS = 50 * 60_000;
const DEADLINE = Date.now() + SETTLE_MS;

test.describe.configure({ mode: 'serial' });
test.setTimeout(60 * 60_000);

interface Doc {
  status: string;
  version: number;
  failureCode: string | null;
  extraction: { data: Record<string, unknown> & { fieldMeta: unknown } } | null;
}

/** Retries on 429 with the server's Retry-After: the seed must not change the rate limits. */
async function send(
  call: () => ReturnType<APIRequestContext['get']>,
): ReturnType<APIRequestContext['get']> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const res = await call();
    if (res.status() !== 429) return res;
    // Seconds per API.md; anything else (an HTTP date) falls back to 5 s instead of NaN.
    const wait = Number(res.headers()['retry-after']);
    const seconds = Number.isFinite(wait) && wait >= 1 ? wait : 5;
    await new Promise((r) => setTimeout(r, seconds * 1000));
  }
  throw new Error('still rate limited after 30 tries');
}

async function upload(page: Page, item: SeedItem): Promise<string> {
  const file = seedFile(item, RUN_ID);
  const res = await send(() =>
    page.request.post('/api/documents/upload', {
      multipart: { file },
      headers: { origin: WEB, 'idempotency-key': `${RUN_ID}-${item.name}` },
    }),
  );
  // 201 = new (or the replay of this run's own upload); 200 would be a duplicate of an older
  // document, which the snapshot would leave out.
  expect(res.status(), `${item.name}: upload`).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function settle(page: Page, id: string, name: string): Promise<Doc> {
  for (;;) {
    const res = await send(() => page.request.get(`/api/documents/${id}`));
    expect(res.ok(), `${name}: read`).toBe(true);
    const doc = (await res.json()) as Doc;
    if (['needs_review', 'failed', 'approved'].includes(doc.status)) return doc;
    if (Date.now() > DEADLINE) throw new Error(`${name}: still ${doc.status} at the deadline`);
    await new Promise((r) => setTimeout(r, 3_000));
  }
}

async function approve(page: Page, id: string, item: SeedItem, doc: Doc): Promise<number> {
  const extracted = doc.extraction?.data;
  if (extracted === undefined) throw new Error(`${item.name}: no extraction to approve`);
  const body =
    item.target === 'correct'
      ? { ...groundTruth(item), fieldMeta: extracted.fieldMeta }
      : extracted;
  const res = await send(() =>
    page.request.post(`/api/documents/${id}/approve`, {
      data: body,
      headers: { origin: WEB, 'if-match': `"${doc.version}"` },
    }),
  );
  expect(res.status(), `${item.name}: approve`).toBe(200);
  return ((await res.json()) as { corrections: number }).corrections;
}

async function seedTenant(page: Page, tenant: Tenant) {
  const items = SEED_PLAN.filter((i) => i.tenant === tenant);
  // Upload everything first so the worker runs while this waits.
  const ids = new Map<SeedItem, string>();
  for (const item of items) ids.set(item, await upload(page, item));

  const summary = { approved: 0, corrections: 0, review: 0, failed: 0, approvedBefore: 0 };
  for (const item of items) {
    const id = ids.get(item) as string;
    const doc = await settle(page, id, item.name);
    if (item.target === 'fail') {
      expect(doc.status, `${item.name}: must fail`).toBe('failed');
      expect(doc.failureCode, `${item.name}: failure code`).toBe(item.failureCode);
      summary.failed += 1;
      continue;
    }
    if (doc.status === 'approved' && item.target !== 'review') {
      // Approved by an earlier attempt of this run.
      summary.approvedBefore += 1;
      continue;
    }
    expect(doc.status, `${item.name}: failed with ${doc.failureCode}`).toBe('needs_review');
    if (item.target === 'review') {
      summary.review += 1;
      continue;
    }
    summary.corrections += await approve(page, id, item, doc);
    summary.approved += 1;
  }
  console.log(`${tenant}: ${JSON.stringify(summary)}`);
}

test('seed the demo tenants through the real pipeline', async ({ page }) => {
  console.log(`seed run ${RUN_ID}, started ${new Date().toISOString()} (export with --since)`);
  await login(page, 'consultant');
  await seedTenant(page, 'acme');

  await page.getByTestId('tenant-switcher').selectOption('globex');
  await expect(page.getByTestId('dashboard-tenant')).toHaveText('globex');
  await seedTenant(page, 'globex');
});
