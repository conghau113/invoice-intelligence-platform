# Invoice Intelligence Platform *(working name)*

Small businesses in Vietnam receive invoices as e-invoice XML, PDFs and phone photos, and someone retypes them into the books. This multi-tenant web app turns each one into **structured, checked data**: XML is parsed exactly; PDFs and photos are read by a vision LLM whose answer is validated against a schema and business rules, then **approved by a person** next to the original. Approved invoices can then be **questioned in Vietnamese or English**; an answer is accepted only if it cites the invoices it came from, otherwise the app says it does not know.

Built by one developer with an AI coding agent, under a test-gated workflow ([How I used AI](#how-i-used-ai)).

![30-second walkthrough of the read-only demo: document list, review screen with evidence highlighting, a photo and an XML invoice, the insights page, switching to Vietnamese](docs/assets/demo.gif)

*Recorded on 2026-11-10 from the production build running locally in read-only demo mode ([how](docs/learning/T4.8-task-notes.md)); every invoice is synthetic. It shows extraction and review only: Q&A, notifications and live progress came later and will be in the demo video. **No public link:** the free cloud host I planned for refused the sign-up, so the deployment pipeline is ready and rehearsed locally but not running anywhere. [Run it locally](#run-it-locally) instead.*

## What it does

| Input | Processing | Output |
|---|---|---|
| Vietnamese e-invoice **XML** | Deterministic parser, XXE-safe, no AI | Structured invoice, exact |
| **PDF / photo** (vi or en) | Photo turned upright (EXIF) and metadata stripped → vision LLM constrained by a JSON Schema → schema validation → business rules | Structured invoice, per-field confidence and evidence, warnings |
| A person | Review screen: original beside the form, click a field to see where it was read | Approved invoice, every correction recorded |
| A **question** ("How much did we pay SAMPLE Co. in March?") | Routed to a checked query over approved invoices (totals, counts) or to hybrid retrieval (vectors + full-text) and a generated answer | Answer with numbered **citations** that open the source invoice, or a refusal |

Progress and notifications arrive over a WebSocket; roles decide who uploads, approves or only reads.

## Measured results

Every number below comes from a report in this repository; the date is when it was measured. All runs used synthetic data; the load, failure and web-performance runs used a fake LLM on a laptop (WSL2), not a server.

### Extraction: 100 synthetic invoices, `gemini-3.5-flash-lite`, 2026-11-09

The fixed set covers 9 variants: clean PDFs, many lines, multi-page, tilted, noisy and low-resolution photos.

| Metric | Result |
|---|---|
| Invoices with all 8 critical fields right (number, series, date, currency, subtotal, total, both tax codes) | **93 / 100** |
| Whole invoice exactly right, every field and line | 85 / 100 |
| Line items, F1 | 0.983 |
| Latency per document, p50 / p95 | 4.6 s / 12.5 s |
| Cost per document at list price / **actually paid** | $0.00450 / **$0** (free tier, no billing account) |
| Prompt-injection sentences hidden in invoices that changed a value | 0 of 24 |

The other candidate, `gemini-3.1-flash-lite`, had all 8 critical fields right on 85 / 100. Invoice by invoice, it won on 2 and lost on 10. It is cheaper ($0.00275 a document at list price) but slower in the tail (p95 22.9 s). Sources: [model comparison](eval/reports/compare-v1.md) with the [hand-written analysis](eval/reports/compare-v1.analysis.md), [full report](eval/reports/v1-gemini-3.5-flash-lite-invoice_extraction-v1.md), thresholds in [ADR 0020](docs/architecture/adr/0020-eval-thresholds.md).

### Q&A with citations: 30 questions × 3 repeats, 2026-11-12

| Metric | Result |
|---|---|
| Every answer cites a source or refuses | **90/90** |
| Right refusals (4 questions the invoices cannot answer, × 3) | 12/12 |
| Retrieval hit@5 on lookup questions | 39/45 |
| Citation precision (an LLM judge checks that each cited source states the sentence) | 36/40 |
| Lookup answers with every expected fact | 27/48 |
| Totals and counts exactly right | 14/24 |

The weak spots are measured, not hidden: lookups asked in Vietnamese were right 9/27 against 18/21 in English, and questions naming the buyer instead of the seller 0/12. The judge's numbers can be optimistic (its limits are listed in the report). Source: [RAG evaluation](eval/reports/rag-v1.md), method in [`eval/rag/`](eval/rag/README.md).

### Load, failures, web performance, security

| What | Result | Source |
|---|---|---|
| Reads at 20 concurrent users (list, deep page, detail, dashboard), 2026-11-16 | p95 19-21 ms over 3 runs, 3,275 requests, 0 errors; target 300 ms | [load test](docs/reports/load-test-v1.md) |
| 20 uploads at the same moment (acknowledgment, before processing) | p95 248-359 ms in the 4 A/B runs after a fix; 9 of 10 runs under the 500 ms target (the 10th: 557 ms) | [load test](docs/reports/load-test-v1.md) |
| 80 uploads at once | p95 0.76-1.3 s on a quiet machine, up to 4.3 s when the host was busy: **over** the target, CPU-bound on one API process | [load test](docs/reports/load-test-v1.md) |
| AI service or worker killed mid-burst, 2026-11-16 | 0 jobs lost, 0 processed twice | [failure drill](docs/reports/failure-drill-v1.md) |
| Redis killed mid-burst | first run: **18 of 18** waiting jobs lost (snapshots only) → turned on AOF → 0 of 18 lost | [failure drill](docs/reports/failure-drill-v1.md) |
| Core Web Vitals, desktop, dashboard / list / review, 2026-11-30 | LCP 727–1,641 ms, CLS ≤ 0.028, INP 16–152 ms (lab): "good" on all three | [web vitals](docs/reports/web-vitals-v1.md) |
| Same pages, mobile preset (not a v1 target) | LCP 2,343-3,208 ms on the dashboard, 2,945-3,877 ms on the list, 6,056-12,668 ms on review: **not good** | [web vitals](docs/reports/web-vitals-v1.md) |
| Dependency scans, 2026-11-28 | 6 high → **0 high** (all 6 in a dev-only CLI; production dependencies were already at 0); 0 licences outside the allow-list or a named, reviewed exception; 0 secrets in git history | [security review](docs/reports/security-review-v1.md) |
| Security controls checked (reduced OWASP ASVS) | 3 marked **fail** and logged, e.g. no daily quota per tenant | [security review](docs/reports/security-review-v1.md) |

### Known limits

- Synthetic invoices are cleaner than real scans, so the extraction scores are an upper bound.
- The worst extraction error is silent: the seller's tax code loses its branch suffix (`…-891`) on 7 of the 26 invoices that print one, with the model reporting high confidence ([analysis](eval/reports/compare-v1.analysis.md)). The review screen does not catch it yet.
- Invoices longer than about 86 lines exceed the output-token cap and are rejected ([analysis](eval/reports/compare-v1.analysis.md)).
- Q&A is weakest in Vietnamese and on totals ([RAG evaluation](eval/reports/rag-v1.md)).
- Redis with AOF `everysec` can still lose the last second of queued jobs, and losing Redis's disk loses every waiting job; a reconciler that re-queues from Postgres is not built ([failure drill](docs/reports/failure-drill-v1.md)).
- Interaction latency (INP) is a lab value with one interaction per page; there is no real-user monitoring ([web vitals](docs/reports/web-vitals-v1.md)).

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>vi / en] --> W[Next.js<br/>BFF + UI]
  W --> A[NestJS API<br/>auth · tenancy · RBAC · Q&A]
  B <-->|WebSocket| A
  A --> P[(PostgreSQL<br/>RLS · pgvector)]
  A --> R[(Redis<br/>queue · cache · rate limits)]
  R --> K[Worker]
  K --> AI[FastAPI AI service<br/>parse · extract · embed · answer]
  A --> AI
  AI --> L[LLM provider]
  W & A --> KC[Keycloak<br/>OIDC · organizations]
  W & A & K & AI -.->|OpenTelemetry| G[Grafana Cloud]
```

- **Tenant isolation that survives a missing `WHERE`:** PostgreSQL Row-Level Security under the application filter, tested against a real database in CI ([ADR 0003](docs/architecture/adr/0003-postgres-rls-tenant-isolation.md), [isolation tests](apps/api/test/tenant-isolation.int-spec.ts), [Q&A isolation and stored-injection tests](apps/api/test/qa-isolation.int-spec.ts)).
- **The LLM is an untrusted component:** one Zod schema drives the form, the API and the model output ([ADR 0004](docs/architecture/adr/0004-contracts-zod-json-schema.md)); rules re-check the arithmetic; a person approves; the model never writes SQL (totals come from a validated query plan); citations are checked against the sources it was given; the provider sits behind an interface ([ADR 0009](docs/architecture/adr/0009-llm-provider-gemini.md)).
- **Two languages on purpose:** TypeScript for the web and the API; Python for the stateless AI service, where the PDF and LLM libraries are ([ADR 0002](docs/architecture/adr/0002-python-ai-service.md)).
- **Asynchronous pipeline that degrades instead of failing:** upload → queue with retries and backoff → worker → AI service, idempotent per document; provider 429s are paced and a circuit breaker holds the queue while the AI service is down ([ADR 0008](docs/architecture/adr/0008-queue-bullmq.md), [ADR 0012](docs/architecture/adr/0012-rate-limiting.md)).
- **Vectors next to the data:** pgvector inside the same database, under the same RLS ([ADR 0011](docs/architecture/adr/0011-pgvector.md)).
- **Observable:** one trace follows an upload from the browser request through the API, the queue and the worker to the AI service, with logs linked to traces and alerts on a stuck queue ([ADR 0015](docs/architecture/adr/0015-observability-otel.md), [setup and screenshots](docs/setup/OBSERVABILITY.md)).
- **Read-only demo build:** writes refused by a guard and by a read-only database transaction, no LLM reachable ([ADR 0018](docs/architecture/adr/0018-public-demo-read-only.md)).

![One upload as one trace in Grafana Tempo: 4 services and 51 spans, from the Next.js route through the NestJS API and its SQL, across the BullMQ queue, to the worker and the FastAPI AI service (fake model, 2026-11-26)](docs/assets/t7.1-upload-trace.png)

Details: [Architecture](docs/architecture/ARCHITECTURE.md) · [Data model](docs/architecture/DATA_MODEL.md) · [API](docs/architecture/API.md) · [AI pipeline](docs/architecture/AI_PIPELINE.md) · [Security](docs/architecture/SECURITY.md) · [20 ADRs](docs/architecture/adr/README.md)

**Stack:** Next.js · React · TypeScript · NestJS · Drizzle · Python/FastAPI · PostgreSQL + pgvector · Redis/BullMQ · Socket.IO · Keycloak · OpenTelemetry · Docker · Caddy · GitHub Actions · Playwright · k6 · Lighthouse

## How I used AI

Most of the code was written by an AI coding agent (Claude Code). I decided what to build and how, reviewed every change, and had to explain each part before it counted as done. The rules the agent works under are in [`CLAUDE.md`](CLAUDE.md); the workflow is in [`WORKFLOW.md`](docs/plan/WORKFLOW.md).

### The loop for each task

The work is split into 76 tasks ([ledger](docs/plan/TASKS.md)), each with a spec written before any code: scope, what is out of scope, and "done when" checks that can be verified ([example](docs/plan/milestones/M7.md)).

1. **Plan, then approve.** The agent reads the spec and the decisions it touches, then proposes the files, the approach and one rejected alternative, with a table checking the plan against the ADRs, the legal notes and the tasks that depend on it. I approve or send it back.
2. **Evidence, not claims.** It must paste the output of every check. Tests run real code: a real Postgres and Redis in containers, a real browser. Every new automated check is shown failing once on bad input ("drills": break the code on purpose, the test must go red), to prove it can fail.
3. **Second opinion.** A reviewer agent with a fresh context reads the diff against the spec; a security auditor joins for auth, upload and LLM work.
4. **Comprehension gate.** I answer three interview-style questions on the concepts without the code. Notes per task are in [`docs/learning/`](docs/learning/), and what I learned and where the agent was wrong goes into the [learning log](docs/learning-log.md).
5. **Hard limits** the agent cannot argue with: no paid service, no dependency outside the licence allow-list, synthetic data only, never read env files (a hook blocks it), never commit unless asked.

### Example prompts

Starting a task (the `/task` command does the same with the cross-check built in, [`.claude/skills/task`](.claude/skills/task/SKILL.md)):

```text
Implement task T8.1 from @docs/plan/milestones/M8.md.
First read the files listed under 'Đọc trước' and CLAUDE.md. Start in plan mode:
list files you will create/change, the approach, one alternative you rejected and why.
Wait for my approval. Then implement, run every check under 'Xong khi', and show the
command output as evidence. Do not touch anything outside this task's scope.
```

Reviewing, where the goal is to learn rather than to get more code (asked in Vietnamese):

```text
Which part of this diff is most likely to break in production? Why?
If I delete this line, which test fails? Run it and show me.
Use the code-reviewer subagent to review this diff against the task spec.
```

### Output I rejected

- **A faster review page that broke editing.** Rendering the document on the server cut the review page's LCP from 1,391-1,448 ms to 826-865 ms, but 14 of 32 review tests failed: the form was on screen before React listened to it, and text typed before that was mixed with the server's value. Reverted; the number is in the [report](docs/reports/web-vitals-v1.md) as a finding, not as a result.
- **A convenient dependency with the wrong licence.** The standard Lighthouse CI package pulled in a package under a source-available licence that is not on the allow-list; I kept plain Lighthouse pinned instead ([learning log](docs/learning-log.md), T7.6).
- **Changing product code to suit the evaluation.** To make the RAG judge stricter the agent edited the production LLM adapter, which would have broken the extraction regression gate and spent CI quota. Undone; the evaluation got its own transport (T5.6).

### Mistakes caught along the way

The dangerous ones looked finished. Task IDs point to rows of the [learning log](docs/learning-log.md).

- **A gate that passed by measuring nothing.** The first Core Web Vitals gate stayed green when no page was measured; and an interaction measured with a script-set value reported INP 16 ms for a select that recorded no input at all. The reviewer caught the first; the agent noticed the second itself, and a drill now makes that run fail ([report](docs/reports/web-vitals-v1.md), "How it is measured").
- **A confident, wrong claim about Redis.** The agent's notes said Redis reloads its old snapshot when AOF is switched on. A throwaway container started empty; the order of steps is now written in both compose files ([failure drill](docs/reports/failure-drill-v1.md)). The same drill found that Redis, with snapshots only, lost 18 of 18 waiting jobs.
- **A benchmark of the wrong thing.** The first load test ran on the dev stack, where file watchers pushed read p95 to 315 ms; on built code it is about 20 ms ([load test](docs/reports/load-test-v1.md), "Two things that distorted the first measurements").
- **A hole found only by rehearsal.** The demo plan removed the account page, but a Keycloak URL (`kc_action=UPDATE_PASSWORD`) still let a signed-in visitor change the shared demo password. Fixed by disabling account actions (T4.7).
- **A trust bug in a first plan.** It forwarded the browser's `X-Forwarded-For` to an API that trusted it, so users could choose the IP written to the audit log. The reviewer caught it (T2.10).
- **A wrong cause written into an ADR.** The agent blamed three schema errors for a failed invoice; the stored output showed the JSON had been cut at the token cap, which became its own task (T4.4, T4.5b).

### How I checked the numbers

Tests and CI use a fake LLM provider; only the evaluation calls real models, by hand, on the free tier, and I checked the provider's billing page before and after real runs. Performance changes are compared in alternating A/B runs because the laptop is noisy, and reports list every run, not the best one. A measurement that went the wrong way stays in the report.

## Legal & data policy

- **Synthetic data only**, in code, tests, prompts, screenshots and the demo: invoices from [`tools/invoice-gen`](tools/invoice-gen/README.md) with a fixed seed, tax codes with **invalid check digits**, `SAMPLE` names and a `SAMPLE – SYNTHETIC DATA` watermark.
- **$0 running cost:** Gemini free tier without a billing account (the free tier lets Google use inputs, which is why only synthetic data is ever sent), self-hosted open-source services, the free tier of Grafana Cloud.
- Libraries are limited to an allow-list of licences, checked in CI; exceptions are reviewed one by one.
- The read-only demo build accepts no uploads, makes no LLM calls and so collects no personal data from visitors.

Details: [LEGAL.md](docs/LEGAL.md)

## Run it locally

Needs Linux or WSL2 with Docker, Node ≥ 24, pnpm and uv ([setup](docs/setup/WSL2.md)).

```bash
git clone https://github.com/conghau113/invoice-intelligence-platform.git
cd invoice-intelligence-platform
pnpm install
LLM_PROVIDER=fake pnpm dev:stack   # infra + migrations, then AI :8000, API :3001, worker, web :3000
```

Open http://localhost:3000 and sign in with a [demo account](docs/setup/DEMO_ACCOUNTS.md): `accountant@acme.example`, password `demo-dev-only` (local stack only), uploads and approves. `LLM_PROVIDER=fake` returns one canned invoice for every PDF or photo and canned answers for questions; to read the real file, drop it and put a free Gemini API key in `GEMINI_API_KEY` in the env file of `apps/ai` (variables listed in its example env file). XML needs no key. The read-only production stack and its deployment: [`infra/prod`](infra/prod/README.md).

## Status and docs

Milestones M0 to M7 (of M0–M8) are implemented (the end-of-milestone reviews are still pending): monorepo and CI; login with tenants and roles; upload and the XML pipeline; LLM extraction and review; accuracy measurement and the read-only demo build; Q&A with citations; rate limiting, caching and realtime; observability, a security review and continuous deployment. M8, in progress, is documentation, the demo video and interview practice. [Roadmap](docs/plan/ROADMAP.md) · [Task ledger](docs/plan/TASKS.md) · [Project overview](docs/PROJECT_OVERVIEW.md) ([Tiếng Việt](docs/PROJECT_OVERVIEW.vi.md)) · [PRD](docs/product/PRD.md) · [NFR](docs/product/NFR.md) · [Demo script](docs/interview/demo-script.md)
