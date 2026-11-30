import { describe, expect, it } from 'vitest';
import {
  apiFailures,
  budgetFromEnv,
  firstScriptChunk,
  GOOD,
  isProductionAsset,
  median,
  runsFromEnv,
  summarize,
  violations,
  type InteractionSample,
  type LighthouseSample,
} from './budget';

function run(page: string, over: Partial<LighthouseSample> = {}): LighthouseSample {
  return {
    page,
    expectedPath: `/vi/${page}`,
    finalPath: `/vi/${page}`,
    lcpMs: 900,
    cls: 0.01,
    tbtMs: 50,
    apiErrors: [],
    ...over,
  };
}

const fastInteraction = (page: string): InteractionSample => ({ page, inpMs: 40, apiErrors: [] });

describe('median', () => {
  it('takes the middle value of an odd count and the mean of the two middles of an even count', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it('refuses an empty list', () => {
    expect(() => median([])).toThrow();
  });
});

describe('violations', () => {
  it('passes pages inside the budget', () => {
    const runs = [run('dashboard'), run('dashboard'), run('dashboard')];
    expect(violations(['dashboard'], runs, [fastInteraction('dashboard')], GOOD)).toEqual([]);
  });

  it('fails a page whose median LCP is over budget', () => {
    const runs = [
      run('review', { lcpMs: 2600 }),
      run('review', { lcpMs: 2700 }),
      run('review', { lcpMs: 1000 }),
    ];
    expect(violations(['review'], runs, [fastInteraction('review')], GOOD)).toEqual([
      'review: LCP 2600 ms > 2500 ms',
    ]);
  });

  it('does not fail on one slow run when the median is fine', () => {
    const runs = [run('documents', { lcpMs: 9000 }), run('documents'), run('documents')];
    expect(violations(['documents'], runs, [fastInteraction('documents')], GOOD)).toEqual([]);
  });

  it('fails CLS and INP over budget', () => {
    const runs = [run('documents', { cls: 0.25 })];
    expect(
      violations(['documents'], runs, [{ page: 'documents', inpMs: 320, apiErrors: [] }], GOOD),
    ).toEqual(['documents: CLS 0.25 > 0.1', 'documents: INP 320 ms > 200 ms']);
  });

  it('fails a page with no interaction measured', () => {
    expect(violations(['dashboard'], [run('dashboard')], [], GOOD)).toEqual([
      'dashboard: no interaction measured',
    ]);
  });

  it('fails a run that measured nothing, or skipped a page', () => {
    expect(violations([], [], [], GOOD)).toEqual(['no page to measure']);
    expect(
      violations(['dashboard', 'review'], [run('dashboard')], [fastInteraction('dashboard')], GOOD),
    ).toEqual(['review: no Lighthouse run']);
  });

  it('fails a metric that is not a number instead of letting NaN compare false', () => {
    expect(
      violations(
        ['review'],
        [run('review', { lcpMs: Number.NaN })],
        [fastInteraction('review')],
        GOOD,
      ),
    ).toContain('review: a metric is not a number');
    expect(
      violations(
        ['review'],
        [run('review')],
        [{ page: 'review', inpMs: Number.NaN, apiErrors: [] }],
        GOOD,
      ),
    ).toContain('review: INP is not a number');
  });

  it('fails a fast run whose page got an API error (it measured an error panel)', () => {
    const runs = [run('review', { apiErrors: ['/api/documents/x 429'], lcpMs: 300 })];
    expect(violations(['review'], runs, [fastInteraction('review')], GOOD)).toEqual([
      'review: API call failed during the run (/api/documents/x 429)',
    ]);
    expect(
      violations(
        ['review'],
        [run('review')],
        [{ page: 'review', inpMs: 20, apiErrors: ['/api/notifications 500'] }],
        GOOD,
      ),
    ).toEqual(['review: API call failed during the interaction (/api/notifications 500)']);
  });

  it('fails a run that ended on another page, even when it was fast', () => {
    const runs = [run('review', { finalPath: '/vi/login', lcpMs: 300 })];
    expect(violations(['review'], runs, [fastInteraction('review')], GOOD)).toEqual([
      'review: measured /vi/login instead of /vi/review',
    ]);
  });
});

describe('summarize', () => {
  it('keeps the order pages were measured in and reports TBT without gating it', () => {
    const highTbt = run('dashboard', { tbtMs: 900 });
    const summary = summarize([highTbt, run('review')], [fastInteraction('dashboard')]);
    expect(summary).toMatchObject([
      { page: 'dashboard', tbtMs: 900, inpMs: 40, runs: 1 },
      { page: 'review', inpMs: null },
    ]);
    expect(violations(['dashboard'], [highTbt], [fastInteraction('dashboard')], GOOD)).toEqual([]);
  });
});

describe('apiFailures', () => {
  const origin = 'http://localhost:3000';
  it('lists failed BFF calls of the page and nothing else', () => {
    expect(
      apiFailures(
        [
          { url: `${origin}/api/documents/1`, status: 429 },
          { url: `${origin}/api/notifications`, status: 200 },
          { url: `${origin}/api/auth/session`, status: 401 },
          { url: `${origin}/_next/static/chunks/a.js`, status: 404 },
          { url: 'http://localhost:3001/api/other', status: 500 },
        ],
        origin,
      ),
    ).toEqual(['/api/documents/1 429', '/api/auth/session 401']);
  });

  it('accepts the 404 that means realtime is not configured, but not other realtime errors', () => {
    expect(apiFailures([{ url: `${origin}/api/realtime/token`, status: 404 }], origin)).toEqual([]);
    expect(apiFailures([{ url: `${origin}/api/realtime/token`, status: 401 }], origin)).toEqual([
      '/api/realtime/token 401',
    ]);
  });
});

describe('runsFromEnv', () => {
  it('defaults to 3 and takes a whole number of at least 1', () => {
    expect(runsFromEnv({})).toBe(3);
    expect(runsFromEnv({ WEB_VITALS_RUNS: '1' })).toBe(1);
  });

  it('refuses a value that would measure nothing', () => {
    for (const bad of ['0', 'abc', '1.5', '-2']) {
      expect(() => runsFromEnv({ WEB_VITALS_RUNS: bad })).toThrow(/WEB_VITALS_RUNS/);
    }
  });
});

describe('budgetFromEnv', () => {
  it('defaults to the "good" thresholds', () => {
    expect(budgetFromEnv({})).toEqual(GOOD);
  });

  it('takes overrides for a drill', () => {
    expect(budgetFromEnv({ WEB_VITALS_LCP_MS: '100' }).lcpMs).toBe(100);
  });

  it('refuses a value that is not a positive number', () => {
    expect(() => budgetFromEnv({ WEB_VITALS_CLS: 'abc' })).toThrow(/WEB_VITALS_CLS/);
    expect(() => budgetFromEnv({ WEB_VITALS_INP_MS: '0' })).toThrow(/WEB_VITALS_INP_MS/);
  });
});

describe('isProductionAsset', () => {
  it('accepts the immutable cache of next start and refuses anything else', () => {
    expect(isProductionAsset('public, max-age=31536000, immutable')).toBe(true);
    expect(isProductionAsset('no-store, must-revalidate')).toBe(false);
    expect(isProductionAsset(null)).toBe(false);
  });
});

describe('firstScriptChunk', () => {
  it('finds the first script chunk and skips stylesheets of the same folder', () => {
    const html =
      '<link href="/_next/static/chunks/a.css"/><script src="/_next/static/chunks/2b.js" async></script>';
    expect(firstScriptChunk(html)).toBe('/_next/static/chunks/2b.js');
  });

  it('gives null when there is none, or the reference is never closed', () => {
    expect(firstScriptChunk('<p>no scripts</p>')).toBeNull();
    expect(firstScriptChunk('src="/_next/static/chunks/c.js')).toBeNull();
  });
});
