/**
 * Web Vitals budget for the Lighthouse run (T7.6, NFR-11). Pure functions: the spec measures,
 * this decides. Thresholds are Google's "good" limits: LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms.
 *
 * Lighthouse loads a page without touching it, so it cannot see INP. INP is measured separately
 * (one scripted interaction per page, read from the Event Timing API); Total Blocking Time is
 * Lighthouse's lab stand-in for it and is reported, not gated.
 */

export interface Budget {
  lcpMs: number;
  cls: number;
  inpMs: number;
}

export const GOOD: Budget = { lcpMs: 2500, cls: 0.1, inpMs: 200 };

/** One Lighthouse run of one page. */
export interface LighthouseSample {
  page: string;
  /** The path the spec asked for, and the one Lighthouse ended on (a lost session lands on login). */
  expectedPath: string;
  finalPath: string;
  lcpMs: number;
  cls: number;
  tbtMs: number;
  /** BFF calls the page made that failed (see apiFailures): the page showed an error state. */
  apiErrors: readonly string[];
}

/** One scripted interaction on one page. */
export interface InteractionSample {
  page: string;
  inpMs: number;
  apiErrors: readonly string[];
}

/**
 * The page's own API calls that failed, as "path status". A page that got 401/403/429/5xx from
 * the BFF draws an error panel, which is fast and would pass: such a run measured the wrong thing.
 * One expected answer is left out: /api/realtime/token says 404 when realtime is not configured
 * (`REALTIME_PUBLIC_URL` unset, as with a local `next start`), and the page then polls instead.
 */
export function apiFailures(
  requests: readonly { url: string; status: number }[],
  origin: string,
): string[] {
  const out: string[] = [];
  for (const r of requests) {
    const url = new URL(r.url);
    if (url.origin !== origin || !url.pathname.startsWith('/api/') || r.status < 400) continue;
    if (url.pathname === '/api/realtime/token' && r.status === 404) continue;
    out.push(`${url.pathname} ${r.status}`);
  }
  return out;
}

export interface PageSummary {
  page: string;
  runs: number;
  lcpMs: number;
  cls: number;
  tbtMs: number;
  inpMs: number | null;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error('median of no values');
  const sorted = [...values].sort((a, b) => a - b);
  const at = (i: number): number => sorted[i] ?? Number.NaN; // in range by construction
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? at(mid) : (at(mid - 1) + at(mid)) / 2;
}

/**
 * Median per page, in the order pages were first seen. The median, not the mean or the best run:
 * one noisy run (GC, a busy CI neighbour) neither fails nor rescues a page on its own.
 */
export function summarize(
  lighthouse: readonly LighthouseSample[],
  interactions: readonly InteractionSample[],
): PageSummary[] {
  const pages = [...new Set(lighthouse.map((s) => s.page))];
  return pages.map((page) => {
    const runs = lighthouse.filter((s) => s.page === page);
    const inp = interactions.filter((s) => s.page === page).map((s) => s.inpMs);
    return {
      page,
      runs: runs.length,
      lcpMs: median(runs.map((s) => s.lcpMs)),
      cls: median(runs.map((s) => s.cls)),
      tbtMs: median(runs.map((s) => s.tbtMs)),
      inpMs: inp.length > 0 ? median(inp) : null,
    };
  });
}

/**
 * Every reason the run fails; empty means within budget. `pages` are the pages that had to be
 * measured: a run that measured nothing (or skipped a page) must not pass by having nothing to judge.
 */
export function violations(
  pages: readonly string[],
  lighthouse: readonly LighthouseSample[],
  interactions: readonly InteractionSample[],
  budget: Budget,
): string[] {
  const out: string[] = [];
  if (pages.length === 0) out.push('no page to measure');
  for (const page of pages) {
    if (!lighthouse.some((s) => s.page === page)) out.push(`${page}: no Lighthouse run`);
  }
  // A run that measured another page, or the page in an error state, proves nothing about it.
  for (const s of lighthouse) {
    if (s.finalPath !== s.expectedPath) {
      out.push(`${s.page}: measured ${s.finalPath} instead of ${s.expectedPath}`);
    }
    for (const e of s.apiErrors) out.push(`${s.page}: API call failed during the run (${e})`);
    // NaN compares false with every budget, so it would pass silently.
    if (![s.lcpMs, s.cls, s.tbtMs].every(Number.isFinite)) {
      out.push(`${s.page}: a metric is not a number`);
    }
  }
  for (const s of interactions) {
    for (const e of s.apiErrors)
      out.push(`${s.page}: API call failed during the interaction (${e})`);
    if (!Number.isFinite(s.inpMs)) out.push(`${s.page}: INP is not a number`);
  }
  for (const p of summarize(lighthouse, interactions)) {
    if (p.lcpMs > budget.lcpMs) out.push(`${p.page}: LCP ${p.lcpMs} ms > ${budget.lcpMs} ms`);
    if (p.cls > budget.cls) out.push(`${p.page}: CLS ${p.cls} > ${budget.cls}`);
    if (p.inpMs === null) out.push(`${p.page}: no interaction measured`);
    else if (p.inpMs > budget.inpMs) out.push(`${p.page}: INP ${p.inpMs} ms > ${budget.inpMs} ms`);
  }
  return out;
}

/** Runs per page: a whole number ≥ 1. Anything else would measure nothing and is refused. */
export function runsFromEnv(env: Readonly<Record<string, string | undefined>>): number {
  const raw = env.WEB_VITALS_RUNS;
  if (raw === undefined || raw === '') return 3;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error('WEB_VITALS_RUNS must be a whole number of at least 1');
  }
  return value;
}

/**
 * The budget, with optional overrides for a drill (e.g. WEB_VITALS_LCP_MS=100 must fail the run).
 * A value that is not a positive number is refused rather than silently ignored.
 */
export function budgetFromEnv(env: Readonly<Record<string, string | undefined>>): Budget {
  const read = (name: string, fallback: number): number => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
    return value;
  };
  return {
    lcpMs: read('WEB_VITALS_LCP_MS', GOOD.lcpMs),
    cls: read('WEB_VITALS_CLS', GOOD.cls),
    inpMs: read('WEB_VITALS_INP_MS', GOOD.inpMs),
  };
}

/**
 * `next start` serves /_next/static with a year-long immutable cache; `next dev` does not. Numbers
 * from a dev server (unminified, no code splitting as in production) would be meaningless.
 */
export function isProductionAsset(cacheControl: string | null): boolean {
  return cacheControl !== null && /\bimmutable\b/.test(cacheControl);
}

/** The first `/_next/static/chunks/*.js` the HTML refers to (string search: no regex to backtrack). */
export function firstScriptChunk(html: string): string | null {
  const prefix = '/_next/static/chunks/';
  for (let at = html.indexOf(prefix); at !== -1; at = html.indexOf(prefix, at + 1)) {
    const end = html.indexOf('"', at);
    const path = end === -1 ? '' : html.slice(at, end);
    if (path.endsWith('.js')) return path;
  }
  return null;
}
