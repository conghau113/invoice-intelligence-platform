import { expect, test, type Page } from '@playwright/test';

/**
 * Walks the production part of docs/interview/demo-script.md (T7.7) on the read-only stack with the
 * demo snapshot imported. Run by hand before a demo or a recording:
 *
 *   DEMO_BASE_URL=https://invoice.localhost DEMO_USER_PASSWORD=... pnpm demo:check
 *
 * Each test is one scene of the script, in order; a red test names the scene that would break live.
 * The numbers are those of the snapshot made by demo/seed-demo.spec.ts (demo/plan.ts).
 */

const PASSWORD = process.env.DEMO_USER_PASSWORD;
const BASE = process.env.DEMO_BASE_URL;

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => {
  // Fail, not skip: an all-skipped run would look like a green check before a live demo.
  if (PASSWORD === undefined || PASSWORD === '' || BASE === undefined) {
    throw new Error(
      'set DEMO_BASE_URL and DEMO_USER_PASSWORD (the production stack, not the dev one)',
    );
  }
});

async function signIn(page: Page, email: string) {
  await page.goto('/vi/login');
  await page.getByTestId('login').click();
  await page.locator('input[name="username"]').fill(email);
  await page.locator('#kc-login').click();
  await page.locator('input[name="password"]').fill(PASSWORD as string);
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(/\/vi\/dashboard$/);
  await page.waitForLoadState('networkidle');
}

interface ListPage {
  items: Array<{ id: string; status: string; sourceType: string }>;
  meta: Record<string, number>;
}

async function list(page: Page, query: string): Promise<ListPage> {
  const res = await page.request.get(`/api/documents?${query}`);
  expect(res.ok(), `list ${query}`).toBe(true);
  return (await res.json()) as ListPage;
}

interface Detail {
  status: string;
  sourceType: string;
  failureCode: string | null;
  extraction: {
    data: { fieldMeta: Record<string, { evidence: { text: string } | null }> };
  } | null;
}

async function detail(page: Page, id: string): Promise<Detail> {
  const res = await page.request.get(`/api/documents/${id}`);
  expect(res.ok()).toBe(true);
  return (await res.json()) as Detail;
}

test('scene 1: sign in, the read-only banner says what the demo is', async ({ page }) => {
  await signIn(page, 'accountant@acme.example');
  await expect(page.getByTestId('dashboard-tenant')).toHaveText('acme');
  await expect(page.getByTestId('info-banner')).toContainText('Bản demo chỉ xem');
});

test('scene 2: acme holds 50 approved invoices, some waiting and the broken files', async ({
  page,
}) => {
  await signIn(page, 'accountant@acme.example');
  await page.goto('/vi/documents?status=approved&pageSize=100');
  await expect(page.getByTestId('documents-screen')).toBeVisible();
  expect((await list(page, 'status=approved&pageSize=100')).items).toHaveLength(50);
  expect((await list(page, 'status=needs_review&pageSize=100')).items.length).toBeGreaterThan(0);

  const failed = (await list(page, 'status=failed&pageSize=100')).items;
  const codes = await Promise.all(
    failed.map(async (d) => String((await detail(page, d.id)).failureCode)),
  );
  expect([...codes].sort((a, b) => a.localeCompare(b))).toEqual([
    'PDF_INVALID',
    'XML_FORBIDDEN_CONSTRUCT',
    'XML_MALFORMED',
    'XML_UNSUPPORTED_CURRENCY',
  ]);
});

test('scene 3: a failed upload explains itself with its code', async ({ page }) => {
  await signIn(page, 'accountant@acme.example');
  const failed = (await list(page, 'status=failed&pageSize=100')).items;
  for (const d of failed) {
    if ((await detail(page, d.id)).failureCode !== 'XML_FORBIDDEN_CONSTRUCT') continue;
    await page.goto(`/vi/documents/${d.id}`);
    await expect(page.getByTestId('failure-code')).toContainText('XML_FORBIDDEN_CONSTRUCT');
    return;
  }
  throw new Error('no XXE document in the snapshot');
});

test('scene 4: a photo read by the model opens next to its data, with no approve button', async ({
  page,
}) => {
  await signIn(page, 'accountant@acme.example');
  const approved = (await list(page, 'status=approved&pageSize=100')).items;
  const photo = approved.find((d) => d.sourceType === 'image');
  expect(photo, 'an approved photo').toBeDefined();
  await page.goto(`/vi/documents/${photo?.id}`);
  await expect(page.getByTestId('review-screen')).toBeVisible();
  await expect(page.getByTestId('image-viewer')).toBeVisible();
  await expect(page.getByTestId('seller')).toBeVisible();
  // The form's footer has rendered (approved: read-only), so the missing button is not just "not yet".
  await expect(page.getByText('Hoá đơn đã duyệt nên chỉ xem được.')).toBeVisible();
  await expect(page.getByTestId('approve-form')).toHaveCount(0);
});

test('scene 5: a PDF waiting for review shows the evidence the model gave', async ({ page }) => {
  await signIn(page, 'accountant@acme.example');
  const waiting = (await list(page, 'status=needs_review&pageSize=100')).items;
  const pdf = waiting.find((d) => d.sourceType === 'pdf');
  expect(pdf, 'a PDF in needs_review').toBeDefined();
  // A header field the model quoted evidence for; the caption shows the quote when it is focused.
  const meta = (await detail(page, pdf?.id as string)).extraction?.data.fieldMeta ?? {};
  const field = ['total', 'subtotal', 'invoiceNo', 'issueDate', 'seller.taxCode'].find(
    (f) => (meta[f]?.evidence?.text ?? '').length >= 12,
  );
  expect(field, 'a header field with evidence').toBeDefined();
  await page.goto(`/vi/documents/${pdf?.id}`);
  await expect(page.getByTestId('pdf-viewer')).toBeVisible();
  await page.getByTestId(`field-${field}`).focus();
  const quote = meta[field as string]?.evidence?.text ?? '';
  expect(quote.length).toBeGreaterThanOrEqual(12);
  await expect(page.getByTestId('evidence-caption')).toContainText(quote.slice(0, 12));
  // Waiting for review, yet not editable: the demo grants read permissions only (a permission
  // reason, not a status one, which the approved photo of scene 4 cannot tell apart).
  await expect(page.getByText('Bạn xem được hoá đơn này nhưng không được sửa.')).toBeVisible();
  await expect(page.getByTestId('approve-form')).toHaveCount(0);
});

test('scene 6: the insights page shows the correction rate and the eval numbers', async ({
  page,
}) => {
  await signIn(page, 'accountant@acme.example');
  await page.goto('/vi/insights');
  const online = page.getByTestId('insights-online');
  // The per-field chart, not the empty state: the 12 model-read documents are approved.
  await expect(online.getByRole('list', { name: 'Tỉ lệ sửa theo field' })).toBeVisible();
  await expect(online).toContainText('Không tính 38 hoá đơn XML đã duyệt');
  // The eval report is baked into the production API image (EVAL_REPORTS_DIR).
  await expect(
    page.getByTestId('insights-offline').getByTestId('bar-seller.taxCode'),
  ).toBeVisible();
});

test('scene 7: a write is refused by the server, not only hidden in the UI', async ({ page }) => {
  await signIn(page, 'accountant@acme.example');
  const [first] = (await list(page, 'status=needs_review&pageSize=10')).items;
  expect(first, 'a document to try approving').toBeDefined();
  const res = await page.request.post(`/api/documents/${first?.id}/approve`, {
    data: {},
    headers: { origin: BASE as string, 'if-match': '"1"' },
  });
  expect(res.status()).toBe(403);
  expect(((await res.json()) as { code?: string }).code).toBe('DEMO_READ_ONLY');
});

test('scene 8: another tenant sees only its own invoices, and English works', async ({ page }) => {
  await signIn(page, 'consultant@demo.example');
  await expect(page.getByTestId('dashboard-tenant')).toHaveText('acme');
  const acme = (await list(page, 'pageSize=100')).items.map((d) => d.id);
  await page.getByTestId('tenant-switcher').selectOption('globex');
  await expect(page.getByTestId('dashboard-tenant')).toHaveText('globex');
  const globex = (await list(page, 'pageSize=100')).items.map((d) => d.id);
  expect(globex.length).toBeGreaterThan(0);
  expect(globex.filter((id) => acme.includes(id))).toEqual([]);

  await page.getByTestId('language-switcher').selectOption('en');
  await expect(page).toHaveURL(/\/en\/dashboard$/);
  await expect(page.getByTestId('info-banner')).toContainText('Read-only demo');
});
