# Core Web Vitals v1 (T7.6)

Date: 2026-11-30. Local stack only (never the public demo: the run uploads a document). LLM provider:
fake (`LLM_PROVIDER=fake`), so no model was called. Harness: [`apps/web/perf/`](../../apps/web/perf/web-vitals.spec.ts),
run with `pnpm perf:web`; CI: [`.github/workflows/lighthouse.yml`](../../.github/workflows/lighthouse.yml).

## Summary

Target (NFR-11): Google's "good" limits, LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms. Gate: median of 3
Lighthouse runs and of 5 interactions per page, **desktop preset** (the product is a desktop web app:
the PRD lists mobile apps as out of scope). Four full runs: the first three on `main` at 27cd8bb (pages
unchanged; the third after the code review made the harness stricter, below), the fourth on the final
build of this task (Intl formatters reused, finding 6):

| Page | LCP (ms) | CLS | INP (ms) | TBT (ms, not gated) | Mobile LCP (ms, not gated) | Desktop target |
|---|---|---|---|---|---|---|
| Dashboard `/vi/dashboard` | 727 / 806 / 890 / 852 | 0 (each) | 152 / 40 / 64 / 48 | 188 / 22 / 455 / 76 | 3,183 / 2,526 / 3,208 / 2,343 | **met** |
| Document list `/vi/documents` | 871 / 922 / 1,013 / 855 | 0.004 (each) | 40 / 24 / 24 / 16 | 74 / 246 / 863 / 24 | 3,375 / 3,877 / 2,945 / 3,114 | **met** |
| Review `/vi/documents/:id` (PDF) | 1,397 / 1,641 / 1,410 / 1,548 | 0.012 / 0.012 / 0.012 / 0.028 | 16 / 24 / 16 / 24 | 169 / 369 / 160 / 258 | 12,668 / 6,241 / 6,056 / 6,129 | **met** |

**Mobile (not gated, reason recorded):** with Lighthouse's mobile preset (slow 4G, 4× CPU slowdown,
simulated) LCP is over 2.5 s on the list and review pages in every run, and on the dashboard in 3 of 4 runs
(2,343 ms in the fourth; corrected 2026-12-13, T8.2). The page's real largest paint happens at its first
paint (observed LCP = observed FCP, 0.2-0.7 s on this machine); the simulated number counts every
script requested before that paint as if the paint waited for it, and the shared JavaScript of the
signed-in pages is large (see "Findings"). Not a target for v1; logged as follow-up.

## How it is measured

- Real sign-in: Playwright signs in as `accountant@acme.example` through Keycloak (no forged session
  cookie: the session must carry a real access token, or the pages would measure an error state).
  Lighthouse 13.5.0 then drives the same Chromium over its DevTools port, so its tab sends that session.
- The review page needs a document: the run uploads the committed synthetic PDF
  (`apps/ai/tests/fixtures/pdf_invoices/invoice-00.pdf`, SAMPLE, sent as `perf.pdf` with a nonce so its
  hash is new) and waits for `needs_review` (worker + AI service with the fake provider).
- A run that measured the wrong thing fails the gate instead of passing fast: it ended on another page
  (a lost session lands on `/login`); a page's own `/api/**` call failed (401/403/429/5xx: the page drew an
  error panel; the 404 of `/api/realtime/token`, meaning realtime is not configured, is the one expected
  answer); a metric is missing or not a number; a page has no run at all; `WEB_VITALS_RUNS` is not a
  whole number ≥ 1. The harness refuses a dev server (`next dev` assets are not `immutable`). The
  mobile run goes through the same checks; a failed one is noted in `web-vitals.json`, never reported
  as a number.
- **INP** cannot come from Lighthouse (a page load has no interaction). It is measured in the same
  browser with the Event Timing API: one real input per page (click the notification bell; arrow key on
  the status filter; type in the seller name field), after React has hydrated the control, 5 times,
  median. Script-set values (`fill`, `selectOption`) are not interactions for the browser and were
  replaced by real input after a first version reported 16 ms for a select that recorded nothing.
  Entries shorter than 16 ms are not reported, so "no entry" reads as 16 ms; that is believed only
  when the UI reacted and the browser reported a `first-input` entry (sent whatever its duration). Drill:
  putting `selectOption` back makes the run fail with "the browser saw no input".
  This is a lab value on a desktop CPU with one interaction, so it is optimistic: field INP needs real
  users (RUM), which v1 does not have.
- TBT (Total Blocking Time) is Lighthouse's lab stand-in for INP: reported, not gated.

## Findings

1. **Review page: the largest paint waits for JavaScript and a second request.** The form, which holds
   the LCP element, is drawn only after the page's JavaScript loads, hydrates and fetches
   `/api/documents/:id`. Tried: read the document on the server and hand it to React Query as
   `initialData`, so the form is in the first HTML. Alternating A/B, 2 rounds × 3 runs:

   | Build | Review LCP desktop | Review LCP mobile |
   |---|---|---|
   | A (client fetch) | 1,391-1,448 ms | 5,870-6,366 ms |
   | B (server read) | 826-865 ms | 3,359-3,544 ms |

   **Reverted:** with B, 14 of 32 tests of `e2e/review.spec.ts` failed (A: 32/32). The form was on
   screen before React listened to it: text typed before hydration was merged with the server value,
   the "newer extraction" banner did not appear, a warning count was off. Doing it properly needs the
   inputs locked until hydration and a review of the version comparison with `initialData`; follow-up
   in `docs/plan/TASKS.md` ("Phát sinh"). Not needed for the desktop target, which A already meets.
2. **Shared JavaScript of the signed-in pages.** `next analyze` (built into Next 16, no new
   dependency): about 37% of the dashboard's client JavaScript is `zod`, pulled in through `contracts`
   by the notification bell and the realtime client that every page in `(app)` mounts; `socket.io`
   is about 2%. Lazy-loading `socket.io` alone (planned as a fix) would not move the numbers, so it
   was not done; moving `zod` out of the first load is the lever for mobile LCP (follow-up).
3. **Fonts:** `next/font` preloads the latin file of every weight declared in the layout: 6 files,
   76 KB in all (Plex Sans 400/500/600/700 and Plex Mono 400/500 declared; files listed in
   `.next/server/next-font-manifest.json`); the Vietnamese subsets load on use. 700 is still used
   through `<strong>`/`<th>`.
   Text paints at first paint with `font-display: swap` (observed LCP = FCP), so fonts do not delay
   the desktop LCP; trimming preloads would help the simulated mobile number only. No change.
4. **Images:** none on these pages (the review viewer draws the PDF on a canvas, loaded lazily).
5. **Theme cookie (T1.6b):** reading it makes every page dynamic; first byte of the dashboard is about
   40 ms here, so prerendering would not change these numbers. Kept.
6. **Dashboard INP: the notification bell (fixed in part).** Samples 48 / 152 / 544 ms in the first run,
   and 200 ms in a single-run check: close to the limit. 20 clicks in a row: p50 80 ms, p90 320 ms, 3
   over 200 ms. The click handler itself takes 1-4 ms; the time is between the handler and the next
   frame, where React draws the popover, whose list formats a date on each of its 20 rows. `formatDate`
   built a new `Intl.DateTimeFormat` per call: 20 builds cost 46-70 ms in Chromium, reusing one 0.1 ms.
   **Fixed:** `apps/web/src/i18n/format.ts` keeps one formatter per locale and options (dates and
   numbers; capped at 200, because invoice currency codes come from data). A/B, 2 rounds × 20 clicks:
   p50 88 / 56 ms → 56 / 56 ms, clicks over 200 ms 7/40 → 5/40. The remaining spikes (230-470 ms,
   1.1-1.3 s before the fix) are not explained by it; one showed 130 ms of input delay, i.e. the main
   thread was busy with something else when the click came. Not fixed. The gate takes the median of
   5 interactions instead of 3 so that a 1-in-8 spike rarely decides a run on its own (fourth run:
   one sample of 864 ms, median 48 ms). If CI goes red on INP, this is the place to look.

## Environment

- Laptop, WSL2 Ubuntu, 8 cores, 9 GiB for WSL; other Windows load not controlled (see T6.6 on noise).
- Web: `next build` + `next start` (production). API and worker: `pnpm dev:api` / `pnpm dev:worker`
  (watch mode, adds noise to server-rendered pages); AI: `LLM_PROVIDER=fake pnpm dev:ai`;
  Postgres/Redis/Keycloak from `pnpm infra:up`.
- Lighthouse 13.5.0 (desktop preset for the gate, default mobile preset for the extra run),
  Playwright 1.64.1 Chromium (full browser, new headless).
- On the CI runner (added 2026-12-13, T8.2): `lighthouse.yml` first passed on PR #78 (run 46482116093,
  2026-11-30). Run 49087816856 on `main` (2026-12-13), desktop medians: dashboard LCP 847 ms, INP 24 ms;
  list 881 ms, 16 ms; review 1,178 ms, 16 ms; CLS ≤ 0.012; mobile LCP (not gated) 3,179 / 3,783 / 5,629 ms.

## Reproduce

```bash
pnpm infra:up
pnpm dev:api            # terminal 1
pnpm dev:worker         # terminal 2
LLM_PROVIDER=fake pnpm dev:ai   # terminal 3
pnpm --filter web build && pnpm --filter web start   # terminal 4 (not `dev`: refused)
pnpm perf:web           # prints the table; HTML reports in apps/web/perf-results/
WEB_VITALS_LCP_MS=100 WEB_VITALS_RUNS=1 pnpm perf:web   # drill: must fail
```
