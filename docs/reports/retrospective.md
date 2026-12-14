# Retrospective (T8.6)

Date: 2026-12-14. Covers M0–M8, from the first commit (2026-10-12) to the end of T8.5 (2026-12-14). T8.3 (demo video) is deferred: the owner records it after the project is done.

## How the numbers were made

Hours actually worked were not recorded: only 8 of 76 tasks have a value in the "Thực tế (h)" column of `docs/plan/TASKS.md`, and the "Giờ thực tế" column of `docs/learning-log.md` is empty. The owner chose (2026-12-14) to measure from git instead of recalling hours. So "actual" below is **calendar time from git, not hours**:

- **Finish date** of a milestone: the time its last task was merged into `main` (Asia/Ho_Chi_Minh time).
- **Commit days**: distinct dates with at least one commit in the milestone's merged branches (M0 also counts its commits made directly on `main`). A day of work that ended without a commit is not counted, and most tasks were committed once at the end, so this undercounts working days.
- **Planned dates and hours** come from `docs/plan/ROADMAP.md` (v2, 2026-10-12: 6 focused hours a day, 6 days a week); per-task estimates come from `TASKS.md`.

Sources: `git log --merges --first-parent main`, `gh pr list --state merged` (72 PRs), `TASKS.md`, `learning-log.md`, `docs/reports/security-review-v1.md`.

## Estimate vs actual, by milestone

| Milestone | Tasks planned → done | Estimate (task hours) | Planned finish, expected · conservative | Actual finish (last merge) | vs expected | Commit days | Estimated hours per commit day |
|---|---|---|---|---|---|---|---|
| M0 Foundation | 10 → 10 | 19.5 | 19/10 · 21/10 | 17/10 | 2 days early | 6 | 3.3 |
| M1 Identity, tenants, RBAC | 9 → 9 | 27.0 | 24/10 · 30/10 | 19/10 | 5 days early | 3 | 9.0 |
| M2 Upload, XML slice | 10 → 11 | 33.0 | 31/10 · 09/11 | 02/11 | 2 days late | 5 | 6.6 |
| M3 LLM extraction, review | 6 → 9 | 27.5 | 05/11 · 14/11 | 07/11 | 2 days late | 5 | 5.5 |
| M4 AI measurement, demo | 8 → 10 | 29.5 | 10/11 · 21/11 | 11/11 | 1 day late | 5 | 5.9 |
| M5 RAG Q&A | 7 → 7 | 22.0 | 16/11 · 28/11 | 14/11 | 2 days early | 3 | 7.3 |
| M6 Rate limit, cache, realtime | 7 → 7 | 20.0 | 20/11 · 05/12 | 17/11 | 3 days early | 3 | 6.7 |
| M7 Observability, security, CD | 7 → 7 | 21.5 | 25/11 · 12/12 | 01/12 | 6 days late | 7 | 3.1 |
| M8 Packaging, interview | 6 → 4 so far | 14.0 (11.0 done) | 28/11 · 17/12 | 14/12 (T8.3 open) | 16 days late | 3 | 3.7 |
| **Total** | **70 → 76** | **214** (193 planned + 21 added) | 28/11 · 17/12 | 14/12 without the video | | **37 distinct days in 64** | |

The plan assumed 6 focused hours a day. "Estimated hours per commit day" is the estimate of the milestone's done tasks divided by its commit days. Above 6 means the work went faster than estimated, below 6 slower, with the caveat on commit days above.

Six tasks were added after the plan, 21 estimated hours: T2.6b app shell and data grid (5.5), T3.7 review-form noise (2), T3.8 reopen (3), T3.9 tech-debt sweep before M4 (5), T4.1b image normalisation (3), T4.5b output-token cap (2.5).

Days with no commit, 3 or more in a row: 23/10–25/10, 27/10–01/11, 18/11–22/11, 02/12–05/12, 08/12–12/12 (23 days in all).

### The 8 tasks with recorded hours

| Task | Estimate (h) | Actual (h) |
|---|---|---|
| T0.0 environment | 2 | 1 |
| T0.1 repo, workspace | 1.5 | 1 |
| T0.2 web scaffold | 2 | 1 |
| T0.3 API scaffold | 2 | 2 |
| T0.4 AI scaffold | 2 | 1.5 |
| T0.5 contracts | 2 | 1.5 |
| T2.9 end-to-end XML slice | 3.5 | 5 |
| T6.6 load test | 3 | 3.5 |
| **Total** | **18** | **16.5** |

Too few to calibrate with: scaffolding came in under its estimate, while the first cross-service slice (T2.9) and the first measurement task (T6.6) went over.

## What the numbers say

- **Until M6 the schedule held.** Every milestone finished within 5 days of its expected date (M1 five days early, M2 and M3 two days late), and M4, where applications were meant to start, finished one day after the expected date and 10 days before the conservative one.
- **Estimates were generous for well-specified feature work** (M1, M2, M5, M6: 6.6–9.0 estimated hours per commit day). The agent writes this kind of code fast once the spec, the contracts and the tests are clear.
- **Estimates were low for work checked against things outside the code**: environment setup (M0, 3.3), observability, security and delivery (M7, 3.1: Grafana Cloud, OpenTelemetry in three runtimes, a CD rehearsal on a container "VM", backups), and documentation where every number had to be traced to a source (M8, 3.7). These tasks spend time on rehearsals, external services and verification, not on writing code.
- **The slip at the end is calendar, not work.** M7's 6 days are mostly the gap 18/11–22/11; M8's are the two gaps in December and T8.1's PR staying open a week (06/12 → 13/12) while a supply-chain advisory was fixed first (PR #82).
- **Scope grew by 6 tasks, 21 estimated hours (+11% on the 193 planned)**, all from findings while working (review-form noise, reopen, image metadata, the output-token cap), not from new features. The Phát sinh list was the place where scope growth was decided instead of absorbed silently.
- **The required recalibration after M1 never happened** (ROADMAP: "Hiệu chỉnh bắt buộc sau M1"), because hours stopped being recorded after M0. This is the main estimation lesson: without actual hours there is nothing to calibrate against.

## What went well

- **The task loop held for every task**: spec with "Xong khi" checks, plan first and approval, evidence from real runs, code review by a subagent, then a 3-question comprehension gate before merge.
- **Reviews and drills caught real defects before merge.** Of 73 learning-log rows, 37 mention a defect found by the code-reviewer or the security-auditor, and 26 mention a drill (deliberately breaking the code to see a test go red). Examples:
  - a class-level decorator that let a viewer call admin routes (T1.4);
  - a forwarded IP header that let users choose their own audit IP (T2.10);
  - a WebSocket namespace open without a token (T6.4);
  - a PDFium crash on 85 of 102 flipped bytes in a JPEG table (T4.1b).
- **Numbers before claims.** Accuracy thresholds were fixed before the runs they judge (ADR 0020), the primary model was chosen by a rule written in advance, and README numbers link to reports. Weak results are published, not hidden: Vietnamese lookups 9/27, Redis losing 18/18 queued jobs before AOF, 80 concurrent uploads over target.
- **Zero cost held.** Free tiers only, billing never enabled, checked on the provider billing pages around real model runs.
- **Decisions are recorded.** 20 ADRs, updated with dated notes instead of rewritten (ADR 0010, 0013, 0014, 0018).

## What did not go well

- **Hours were not tracked**, so estimates could not be calibrated (above).
- **The agent's tests often proved less than their names said.** Drills found tests that stayed green after the behaviour was removed: T2.6, T2.6b, T2.9, T3.8, T4.2, T5.1, T5.2, T5.4, T5.5, T7.2. A green test was not evidence until a drill had turned it red.
- **The agent stated things it had not checked**, and review or measurement had to correct them:
  - a non-existent ADR quoted (T3.3);
  - a wrong root cause written into an ADR (T4.4);
  - "Redis loads the RDB when AOF is turned on" (T6.7, false);
  - a summary sentence copied instead of the table it summarised (T8.1);
  - tests counted by grepping `it(` (T8.2, T8.4).
- **Measurements were set up wrong the first time**: a load test on the dev stack with file watchers (T6.6), INP measured with a synthetic `selectOption` (T7.6), an image-cleaning rate computed with rejected images dropped from the denominator (T4.1b).
- **Plans read only their own spec at first** and missed what later tasks needed (T1.1, T0.8, T0.9). The `/task` skill now checks the plan against the whole roadmap.
- **The e2e suite became flaky in M6 and was never fixed**: the notes record flaky tests on PRs #64–#66, #81, #82, #88 and #90, and the job had to be rerun before merging #82, #88 and #90 (see the first debt item).
- **No public demo.** Oracle Always Free sign-up was refused twice. The fallback in ADR 0010 is in effect, so the public demo is the deferred video (T8.3).
- **The end-of-milestone checks for M2–M7 are still open.** These are 2 hours each in the plan: a debugging exercise and a check without AI.

## Technical debt

Ordered by what it costs or risks now. Only items with a source are listed; the full list is the Phát sinh section of `TASKS.md` (458 rows logged over the project, most handled inside later tasks).

| # | Item | Why it matters | Way out | Source |
|---|---|---|---|---|
| 1 | **e2e flaky from rate limiting**: almost every spec signs in as `accountant`, the per-user `read` bucket (120/min) runs dry mid-suite, screens show 429, and some test routes read the body of a 429 as data | CI needs reruns; retries hide real failures (5th repeat on PR #90, `review.spec.ts:736` failing on both attempts) | One user per spec group (dev realm), or a `read` bucket set by env for e2e; test routes ignore non-200 answers; then turn retries off | `TASKS.md` Phát sinh 2026-11-27, 2026-11-28, 2026-12-13; owner decision 2026-12-14: separate task right after M8 |
| 2 | **No reconciler for the queue** | AOF `everysec` can still lose the last second of jobs, and losing Redis's disk loses every waiting job | Periodic job: find documents `queued` without a job in Redis and enqueue them again | `docs/reports/failure-drill-v1.md`, README Known limits |
| 3 | **Seller tax code loses its branch suffix** (7 of 26) with high confidence; the review screen does not flag it | Silent wrong value on a critical field | Compare values with the PDF text layer token by token (13 of 13 wrong values caught in T4.4, no false alarm in 670) | `eval/reports/compare-v1.analysis.md`, `docs/architecture/SECURITY.md` §6 |
| 4 | **No daily quota per tenant** | One tenant can spend the shared free-tier quota all day at the bucket's refill rate | Daily counter per tenant for upload and Q&A | Security review v1: fail |
| 5 | **Sockets per user or tenant are not bounded**; the handshake skips the rate limiter | Resource exhaustion by one client | Limit connections per user and tenant at the gateway | Security review v1: fail; Phát sinh T6.4 |
| 6 | **Invoices over about 86 lines are rejected** (output-token cap 12,288) | Long invoices cannot be extracted | Split extraction by page or by line block | `docs/architecture/AI_PIPELINE.md` §8 |
| 7 | **PDFium runs without process isolation** and without a time limit | A malformed file can crash the AI service | Run rendering in a subprocess with a timeout | `docs/architecture/SECURITY.md` §6 |
| 8 | **Precomputed answers for the public demo** are not built, so Q&A is off on the demo build | Recruiters cannot try Q&A on the demo | Stored answers for a published question list, served by a GET route | ADR 0018 (update 2026-12-13) |
| 9 | **Members page** in the admin menu leads nowhere; `GET /qa/history` not built | A visible dead end in the UI | Build the page or hide the menu item | Phát sinh T8.2 |
| 10 | **Index jobs carry no `traceparent`** | RAG indexing traces are orphans | Pass it in the job data like extraction | `docs/learning/T7.1-task-notes.md` |
| 11 | **Invoice number cut off** in the review form at 1440 px (`INV-262210469`) | Critical field hard to read; must be fixed before recording the video | Widen the column, add the field to the no-truncation test | Phát sinh T4.8 |
| 12 | **Gates not automated**: Mermaid syntax, README numbers against reports, read-cache hit rate never measured under real use | Docs can drift silently | Decide per item (each needs a dependency or network access) | Phát sinh T8.1, T8.2 |
| 13 | **Deploys interrupt service about 15 s** (one container per service) | Visible downtime on each deploy once a VM exists | Two replicas behind Caddy, or blue/green | `docs/learning/T7.5-task-notes.md` |
| 14 | **Two Sonar code smells** in `apps/web/perf` (cognitive complexity, fixed wait) | Maintainability only | Split `violations`; wait for the observer entry | Phát sinh T7.6 |
| 15 | **Open dependency PRs** (#72 jose 6, #73 TypeScript 7, #83–#87 grouped bumps) and two stale worktrees of earlier Next.js upgrades | Majors need migration work; stale branches confuse | Review the majors one by one; remove the worktrees | GitHub, `git worktree list` |

## Where it could go next

- **Reliability first**: items 1 and 2, then a public VM when one is available (CD is ready: set `DEPLOY_HOST`).
- **Extraction quality**: the text-layer check (3), long invoices (6), and real-scan data once there is a legal source.
- **Q&A**: Vietnamese lookups and totals are the weak spots (9/27, 14/24 in `eval/reports/rag-v1.md`); group-by questions are not supported.
- **Product**: the members page, Q&A history, precomputed demo answers.

## If I started again

- Record actual hours from the first task, and recalibrate after M1 as the plan said.
- Pick a fallback host early instead of waiting twice for Oracle.
- Give e2e its own users or rate-limit settings from the day rate limiting landed (T6.1), before the flakes became normal.
- Treat a test as evidence only after a drill has made it fail, from M0, not from the first time a drill found a weak test.
- Ask the agent for a source (file and line) behind every claim it writes in docs from M0. Measured numbers were part of the plan from the start, but a table tracing each written number to its source only came in T8.1, after the agent had already written unchecked statements into ADRs and notes.
