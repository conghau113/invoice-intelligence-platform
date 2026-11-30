import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import { invoicePdf, uploadFile } from '../e2e/support/documents';
import { login } from '../e2e/support/login';
import {
  apiFailures,
  budgetFromEnv,
  firstScriptChunk,
  isProductionAsset,
  runsFromEnv,
  summarize,
  violations,
  type InteractionSample,
  type LighthouseSample,
  type PageSummary,
} from './budget';

/**
 * Core Web Vitals of the three main pages (T7.6, NFR-11), signed in through the real Keycloak.
 *
 * Lighthouse drives the same Chromium as Playwright over the DevTools port: a persistent context
 * is the browser's default context, so the session cookie Playwright got at sign-in is the one
 * Lighthouse's tab sends. Gated on the desktop preset (the product is a desktop web app, PRD: no
 * mobile apps); one mobile run per page is recorded for the report, not gated.
 */

const WEB = 'http://localhost:3000';
const RUNS = runsFromEnv(process.env);
/**
 * Interactions per page. More than the Lighthouse runs: one INP sample is cheap (a page load and a
 * click), and on a busy machine 5 to 7 of 40 clicks on the bell spiked past 200 ms (T7.6).
 * The median of 5 turns that into a red run far less often than the median of 3, without moving
 * the threshold. A drill with WEB_VITALS_RUNS=1 keeps it at 5 too.
 */
const INTERACTIONS = Math.max(RUNS, 5);
const OUT = join(process.cwd(), 'perf-results');

/** A port nobody listens on now. 9222 is avoided on purpose: a developer's Chrome often holds it. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('no port')),
      );
    });
  });
}

/**
 * Worst Event Timing duration of the interactions the action causes: what INP reports for a page
 * that had only this interaction. Entries under 16 ms are not reported by the browser, so "none"
 * means under 16 ms, but only once two things are proven: `settled` (the UI reacted) and a
 * `first-input` entry (the browser counted a real input; it is reported whatever its duration).
 * Without the second, an input the browser does not count (a script-set value) would read 16 ms.
 */
async function measureInteraction(
  page: Page,
  act: () => Promise<void>,
  settled: () => Promise<void>,
): Promise<number> {
  await page.evaluate(() => {
    const w = window as unknown as { __inp: number[]; __firstInput: number };
    w.__inp = [];
    w.__firstInput = 0;
    new PerformanceObserver((list) => {
      w.__firstInput += list.getEntries().length;
    }).observe({ type: 'first-input', buffered: true });
    new PerformanceObserver((list) => {
      // interactionId is in Chromium but not yet in TypeScript's DOM types.
      for (const e of list.getEntries() as Array<
        PerformanceEventTiming & { interactionId?: number }
      >) {
        if (e.interactionId) w.__inp.push(e.duration);
      }
    }).observe({
      type: 'event',
      durationThreshold: 16,
      buffered: false,
    } as PerformanceObserverInit);
  });
  await act();
  await settled();
  // Event Timing entries are queued after the next paint; give the observer time to receive them.
  await page.waitForTimeout(500);
  const { durations, firstInput } = await page.evaluate(() => {
    const w = window as unknown as { __inp: number[]; __firstInput: number };
    return { durations: w.__inp, firstInput: w.__firstInput };
  });
  if (firstInput === 0) throw new Error('the browser saw no input: INP would measure nothing');
  return durations.length > 0 ? Math.max(...durations) : 16;
}

type Result = NonNullable<Awaited<ReturnType<typeof lighthouse>>>['lhr'];

/** A metric Lighthouse could not compute fails the run instead of passing as 0 or NaN. */
function metric(lhr: Result, id: string): number {
  const value = lhr.audits[id]?.numericValue;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Lighthouse gave no usable ${id} for ${lhr.finalDisplayedUrl}`);
  }
  return value;
}

/** One Lighthouse result as a sample: where it ended, the three metrics, the page's failed API calls. */
function sampleOf(target: Target, lhr: Result): LighthouseSample {
  if (lhr.runtimeError) throw new Error(`Lighthouse ${target.page}: ${lhr.runtimeError.code}`);
  const details = lhr.audits['network-requests']?.details;
  const requests =
    details?.type === 'table'
      ? details.items.map((i) => ({ url: String(i.url), status: Number(i.statusCode) }))
      : [];
  return {
    page: target.page,
    expectedPath: target.path,
    finalPath: new URL(lhr.finalDisplayedUrl).pathname,
    lcpMs: Math.round(metric(lhr, 'largest-contentful-paint')),
    cls: Number(metric(lhr, 'cumulative-layout-shift').toFixed(3)),
    tbtMs: Math.round(metric(lhr, 'total-blocking-time')),
    apiErrors: apiFailures(requests, WEB),
  };
}

interface Target {
  page: string;
  path: string;
  /** The control the interaction uses; measured only once React has attached its handlers. */
  control: string;
  /**
   * One user interaction typical of the page, and how to tell it took effect. Real input only
   * (mouse, keyboard): Playwright's fill/selectOption set values from script, which the browser
   * does not count as an interaction, so INP would see nothing.
   */
  act: (p: Page) => Promise<void>;
  settled: (p: Page) => Promise<void>;
}

function targets(documentId: string): Target[] {
  return [
    {
      page: 'dashboard',
      path: '/vi/dashboard',
      control: '[data-testid="notification-bell"]',
      act: (p) => p.getByTestId('notification-bell').click(),
      settled: (p) => expect(p.getByTestId('notifications')).toBeVisible(),
    },
    {
      page: 'documents',
      path: '/vi/documents',
      control: '#f-status',
      act: async (p) => {
        await p.locator('#f-status').focus();
        await p.keyboard.press('ArrowDown'); // the first status after "all"
      },
      settled: (p) => expect(p).toHaveURL(/status=/),
    },
    {
      page: 'review',
      path: `/vi/documents/${documentId}`,
      control: '[data-testid="field-seller.name"]',
      act: async (p) => {
        await p.getByTestId('field-seller.name').click();
        await p.keyboard.press('End');
        await p.keyboard.type('X');
      },
      settled: (p) => expect(p.getByTestId('field-seller.name')).toHaveValue(/X$/),
    },
  ];
}

/**
 * React marks a hydrated element with its props; before that, input on it is lost (the server
 * HTML is on screen but nothing listens). `networkidle` does not imply hydration.
 */
async function hydrated(p: Page, selector: string): Promise<void> {
  await p.waitForFunction(
    (sel) => {
      const el = document.querySelector(sel);
      return el !== null && Object.keys(el).some((k) => k.startsWith('__reactProps$'));
    },
    selector,
    { timeout: 30_000 },
  );
}

function table(rows: PageSummary[], mobileLcp: Map<string, number>): string {
  const lines = [
    '| Page | Runs | LCP (ms) | CLS | INP (ms) | TBT (ms, not gated) | Mobile LCP (ms, not gated) |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const r of rows) {
    lines.push(
      `| ${r.page} | ${r.runs} | ${r.lcpMs} | ${r.cls} | ${r.inpMs ?? '-'} | ${r.tbtMs} | ${mobileLcp.get(r.page) ?? '-'} |`,
    );
  }
  return lines.join('\n');
}

test('Core Web Vitals of the three main pages stay "good"', async () => {
  test.setTimeout(15 * 60_000);
  const budget = budgetFromEnv(process.env);
  mkdirSync(OUT, { recursive: true });

  const port = await freePort();
  // '' = Playwright makes and removes a throw-away profile itself.
  const context: BrowserContext = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    baseURL: WEB,
    args: [`--remote-debugging-port=${port}`],
  });
  try {
    const page = await context.newPage();

    // A dev server's numbers mean nothing: refuse before measuring.
    const html = await (await page.request.get('/vi/login')).text();
    const chunk = firstScriptChunk(html);
    if (chunk === null) throw new Error('no script chunk in /vi/login: is the web running?');
    const asset = await page.request.get(chunk);
    expect(
      isProductionAsset(asset.headers()['cache-control'] ?? null),
      'the web is not a production build: run `pnpm --filter web build` then `pnpm --filter web start`',
    ).toBe(true);

    await login(page, 'accountant');

    // A document to review: a synthetic PDF through the real queue (fake LLM in CI).
    await page.goto('/vi/upload');
    await page.waitForLoadState('networkidle');
    const upload = await uploadFile(page, invoicePdf('perf.pdf'));
    expect(upload.status).toBe(201);
    await page.goto('/vi/documents');
    await expect(
      page.getByTestId(`document-row-${upload.id}`),
      'not needs_review: are the worker and the AI service (LLM_PROVIDER=fake) running?',
    ).toHaveAttribute('data-status', 'needs_review', { timeout: 60_000 });
    await page.close();

    const lighthouseRuns: LighthouseSample[] = [];
    const interactions: InteractionSample[] = [];
    const mobileLcp = new Map<string, number>();
    // Mobile is recorded, not gated: a mobile run that went wrong is noted, never a number.
    const mobileNotes: string[] = [];
    const measured = targets(upload.id);
    const pages = measured.map((t) => t.page);

    for (const target of measured) {
      for (let i = 0; i < RUNS; i++) {
        const result = await lighthouse(
          `${WEB}${target.path}`,
          { port, output: 'html', logLevel: 'error', onlyCategories: ['performance'] },
          desktopConfig,
        );
        if (!result) throw new Error(`Lighthouse returned nothing for ${target.path}`);
        // Saved before it is judged: a run that fails is the one whose report is needed.
        if (i === 0)
          writeFileSync(join(OUT, `${target.page}-desktop.html`), result.report as string);
        lighthouseRuns.push(sampleOf(target, result.lhr));
      }

      const mobile = await lighthouse(`${WEB}${target.path}`, {
        port,
        output: 'html',
        logLevel: 'error',
        onlyCategories: ['performance'],
      });
      try {
        if (!mobile) throw new Error('no result');
        writeFileSync(join(OUT, `${target.page}-mobile.html`), mobile.report as string);
        const m = sampleOf(target, mobile.lhr);
        if (m.finalPath !== m.expectedPath) throw new Error(`ended on ${m.finalPath}`);
        if (m.apiErrors.length > 0) throw new Error(`API errors: ${m.apiErrors.join(', ')}`);
        mobileLcp.set(target.page, m.lcpMs);
      } catch (e) {
        mobileNotes.push(`${target.page}: ${e instanceof Error ? e.message : String(e)}`);
      }

      for (let i = 0; i < INTERACTIONS; i++) {
        const p = await context.newPage();
        const responses: { url: string; status: number }[] = [];
        p.on('response', (r) => responses.push({ url: r.url(), status: r.status() }));
        await p.goto(target.path);
        await p.waitForLoadState('networkidle');
        await hydrated(p, target.control);
        const inpMs = await measureInteraction(
          p,
          () => target.act(p),
          () => target.settled(p),
        );
        interactions.push({ page: target.page, inpMs, apiErrors: apiFailures(responses, WEB) });
        await p.close();
      }
    }

    const summary = summarize(lighthouseRuns, interactions);
    const report = table(summary, mobileLcp);
    writeFileSync(
      join(OUT, 'web-vitals.json'),
      JSON.stringify(
        {
          budget,
          summary,
          lighthouseRuns,
          interactions,
          mobileLcp: Object.fromEntries(mobileLcp),
          mobileNotes,
        },
        null,
        2,
      ),
    );
    console.log(`\n${report}\n`);
    if (mobileNotes.length > 0)
      console.log(`Mobile runs not recorded:\n- ${mobileNotes.join('\n- ')}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `## Core Web Vitals (desktop, median)\n\n${report}\n`,
      );
    }
    expect(violations(pages, lighthouseRuns, interactions, budget)).toEqual([]);
  } finally {
    await context.close();
  }
});
