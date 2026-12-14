# Architecture

> Status: **v1 as built, checked against the code on 2026-12-13 (T8.2).** The baseline was frozen on 2026-10-12; since then this file describes the system as it is, and every decision behind it is an ADR in [`adr/`](adr/README.md). A decision that changes needs an ADR update or a superseding ADR, never only an edit here.
> Diagrams use Mermaid so they render on GitHub and stay diff-able. C4 levels: 1 = §2, 2 = §3, 3 = §4.
> Constraint: **zero monetary cost**. Anything that costs money is optional and needs the owner's explicit approval.

## 1. Context

Small and mid-size businesses receive invoices and receipts as Vietnamese e-invoice XML files, PDFs, and phone photos. Someone has to key the data in, check the totals, and later answer questions such as "how much did we pay supplier X last quarter?". This system automates the capture, keeps a human in the loop for approval, and lets users query their own approved data with cited answers.

Non-goals: tax filing, accounting ledger, payments, issuing invoices, mobile apps, processing real customer data.

## 2. System context (C4 level 1)

```mermaid
flowchart LR
  user["Accountant / Viewer / Tenant admin<br/>(browser, vi/en)"]
  sys["Invoice Intelligence Platform"]
  kc["Keycloak<br/>(identity, organizations)"]
  llm["LLM provider API<br/>(Gemini free tier; no production fallback yet, ADR 0009; fake in tests)"]
  obs["Grafana Cloud free<br/>(traces, logs, metrics)"]
  user -->|HTTPS| sys
  sys -->|OIDC| kc
  sys -->|extraction, embeddings, answers<br/>synthetic data only| llm
  sys -->|OTLP| obs
```

Keycloak runs inside the same deployment; it is drawn outside the system boundary because it is an off-the-shelf identity provider. OTLP export works from every service in development; in the production compose only the web can reach the internet, so the API, worker and AI service export nothing there until a collector is added (TASKS.md, Phát sinh T7.5).

## 3. Containers (C4 level 2)

```mermaid
flowchart TB
  subgraph browser["Browser"]
    web_ui["Next.js UI (React, next-intl)"]
  end
  subgraph app["Application (Docker Compose: laptop in dev; production stack rehearsed locally, no VM yet, ADR 0010)"]
    caddy["Caddy<br/>TLS, / → web, /auth → Keycloak"]
    web["apps/web<br/>Next.js server (BFF: session, SSR, upload proxy)"]
    api["apps/api<br/>NestJS REST + WebSocket gateway"]
    worker["apps/api worker<br/>BullMQ consumers"]
    ai["apps/ai<br/>FastAPI: extract (XML parser / LLM), embed, answer"]
    pg[("PostgreSQL 17 + pgvector<br/>RLS per tenant")]
    redis[("Redis<br/>queue, cache, rate limit, pub/sub")]
    files[("File volume DATA_DIR<br/>via StoragePort")]
    kc["Keycloak"]
  end
  llm["LLM provider API"]
  web_ui --> caddy
  caddy --> web
  caddy -->|/auth/realms, /auth/resources| kc
  web_ui <-->|"Socket.IO /realtime (T6.4): dev direct to api, demo off (no public route)"| api
  web -->|REST + bearer token| api
  web --> kc
  api --> pg
  api --> redis
  api --> files
  api -->|verify JWT via JWKS| kc
  api -->|"HTTP, internal network: Q&A classify/answer, query embedding"| ai
  worker --> redis
  worker --> pg
  worker --> files
  worker -->|"HTTP, internal network: extract (multipart), index"| ai
  ai --> llm
```

The API and the worker are two processes built from the same NestJS code (`apps/api/src/main.ts`, `apps/api/src/worker.ts`). Both call the AI service: the worker for the slow, queued work (extraction, indexing), the API for the steps of one question, which a user waits for (T5.3, T5.4).

## 4. Components

| Component | Responsibility | Does NOT do |
|---|---|---|
| `apps/web` (Next.js) | UI, i18n routing, login session (BFF: tokens stay server-side in httpOnly cookies), streams uploads to the API | Business rules that must be enforced; direct DB or file access |
| `apps/api` (NestJS) | Auth (JWT via JWKS), tenancy, RBAC, upload validation, documents, review, Q&A orchestration, rate limiting, realtime gateway, demo read-only mode | Calling LLMs directly; heavy CPU work |
| `apps/api` worker | Queue consumers: extraction, indexing; retries, circuit breaker | Serving HTTP |
| `apps/ai` (FastAPI) | Stateless AI functions: XML parsing, PDF→image, LLM extraction with schema, chunking, embeddings, answers with citations | Persisting data; knowing about users; being reachable from the internet |
| `StoragePort` | Interface for files; `LocalFs` adapter now, SeaweedFS adapter optional (ADR 0017) | — |
| `packages/contracts` | Zod schemas (Invoice, API DTOs), business rules, exported JSON Schema for Python | Runtime I/O |
| PostgreSQL + pgvector | System of record; Row-Level Security; vector + full-text search | — |
| Redis | BullMQ queues, cache, token buckets, Socket.IO adapter | Being a source of truth |
| Keycloak | Users, organizations (tenants), roles, tokens | App permissions beyond roles |
| Caddy | TLS (Let's Encrypt), path routing (`/` → web, `/auth/realms/*` and `/auth/resources/*` → Keycloak; the API is not public), security headers | Application logic |

Design patterns used deliberately (and where): **Ports & Adapters** (StoragePort, LLMProvider), **Strategy** (LLM providers; extraction path XML vs vision), **State Machine** (document lifecycle), **Repository** (Drizzle data access per module), **Cache-aside**, **Circuit Breaker**, **Idempotent Consumer**, **BFF** (web session), **Single source of truth for contracts** (Zod → JSON Schema), **Feature flags for environments** (`DEMO_READ_ONLY`).

### 4.1 Components of `apps/api` (C4 level 3)

One NestJS code base, two processes. Each feature lives in `src/modules/<feature>/{domain,application,infra,http}`; `application` talks to the outside only through ports (interfaces) whose `infra` adapters are bound in the module, so tests swap in fakes (`testing/`). Names below are the classes in the code.

```mermaid
flowchart TB
  web["apps/web server (BFF)"]
  browser["Browser socket"]
  subgraph apiproc["API process: src/main.ts"]
    chain["Request chain, in order: DemoReadOnlyGuard, JwtAuthGuard (JoseTokenVerifier, JWKS), PermissionsGuard, RateLimitGuard (RedisRateLimiter), TenantTransactionInterceptor; errors as Problem Details (ProblemDetailsFilter)"]
    docs["documents: upload, list, detail, file<br/>DocumentsService, DocumentsListService, DocumentDetailService, DocumentFileService"]
    review["review: approve, reopen<br/>ApproveService, ReopenService"]
    qa["qa: ask, answered over SSE<br/>QaService, HttpQaModel"]
    retrieval["search: RetrievalService<br/>pgvector + full-text, RRF; HttpQueryEmbedder"]
    insights["insights: InsightsService"]
    notif["notifications: NotificationsService"]
    rt["realtime: RealtimeTokenService, RealtimeGateway<br/>(Socket.IO, Redis adapter)"]
    admin["admin jobs: AdminJobsService"]
    readcache["TenantReadCache<br/>cache-aside, tenant in every key, coalescing"]
  end
  subgraph both["Used by both processes"]
    sm["DocumentStateMachine<br/>only writer of documents.status; audit and notification in the same transaction"]
    tdb["TenantDbService<br/>transaction with app.tenant_id (RLS)"]
    storage["StoragePort: LocalFsStorage"]
    pub["RedisEmitterPublisher<br/>document.updated, notification.created after COMMIT"]
  end
  subgraph workerproc["Worker process: src/worker.ts"]
    ew["ExtractionWorker + ProviderGuard (limiter, circuit breaker)<br/>ExtractionProcessor, AiExtractionHandler, ExtractionResultCache, HttpAiExtractor"]
    iw["IndexWorker<br/>IndexProcessor, HttpAiIndexer, ChunkStore"]
  end
  pg[("PostgreSQL + pgvector")]
  redis[("Redis")]
  ai["apps/ai"]
  web -->|REST + bearer| chain
  browser -->|WebSocket, 60 s handshake token| rt
  chain --> docs & review & qa & insights & notif & admin
  docs -->|enqueue extraction| redis
  admin -->|retry| redis
  review -->|enqueue index| redis
  docs & review & admin --> sm
  sm -->|invalidate| readcache
  docs --> storage
  docs & insights --> readcache
  qa --> retrieval
  qa -->|classify, answer| ai
  retrieval -->|embed query| ai
  sm --> tdb
  sm --> pub
  pub --> redis
  rt --> redis
  readcache --> redis
  tdb --> pg
  ew -->|take job| redis
  ew --> sm
  ew --> storage
  ew -->|extract| ai
  iw -->|take job| redis
  iw -->|index| ai
  iw --> tdb
```

### 4.2 Components of `apps/ai` (C4 level 3)

Stateless FastAPI service (ADR 0002): no database, no user identity, reachable only on the internal network, every route except `/health` behind the service token (the generated `/docs`, `/redoc` and `/openapi.json` exist only outside production, `app/main.py:18`).

```mermaid
flowchart LR
  caller["API and worker"]
  subgraph aiproc["apps/ai: app/main.py"]
    routers["routers: extract.py (/extract, /extract/version), rag.py (/index, /embed), qa.py (/classify, /answer), health.py"]
    extract["services/extract.py<br/>XML: xml_invoice.py (no LLM); PDF: pdf_pages.py; photo: image_normalize.py"]
    rag["services/chunking.py, embed.py"]
    answer["services/answer.py"]
    prompts["prompts/: invoice_extraction, qa_route, qa_answer (versioned)"]
    schemas["schemas/generated.py, qa_generated.py<br/>generated from packages/contracts (ADR 0004)"]
    providers["providers/: base.py (LLMProvider), gemini.py, openai_compat.py, fake.py, embedding.py, pricing.py"]
  end
  llm["LLM provider API"]
  caller -->|bearer service token| routers
  routers --> extract & rag & answer
  extract & answer --> prompts
  extract & answer --> schemas
  extract & rag & answer --> providers
  providers --> llm
```

## 5. Repository layout

```text
.
├── apps/
│   ├── web/            Next.js (App Router, next-intl, shadcn/ui); src/features/<feature>/{components,hooks,api,schemas}
│   ├── api/            NestJS (modules/<feature>/{domain,application,infra,http}), src/worker.ts
│   └── ai/             FastAPI (routers, services, providers, prompts, schemas)
├── packages/
│   ├── contracts/      Zod schemas, rules, JSON Schema export
│   ├── logger/         Shared pino config with redaction
│   └── telemetry/      Shared OpenTelemetry setup for the Node services (T7.1)
├── tools/invoice-gen/  Synthetic invoice generator (JSON + XML + PDF, legally safe fake data)
├── eval/               Frozen datasets (files + manifest), runners, baselines, reports, RAG eval
├── infra/              keycloak realm, grafana dashboards, prod/ (compose, Caddyfile, backup and restore, demo snapshot, rehearsal VM)
├── load/               k6 scripts (k6/) and failure drills (drill/)
├── scripts/            Repo gates (`pnpm check`), dev stack launcher, licence check, deploy tests
├── docs/               Product, architecture, ADRs, plan, setup, legal, reports, interview, learning log
└── .claude/            Agent config: settings, hooks (Node), agents, skills
```

Frontend structure: `app/[locale]/...` route files stay thin; logic lives in `src/features/<feature>`; shared list/detail/form building blocks live in `src/components/common` and every list page must use them.

## 6. Key flows

### 6.1 Upload → extraction → review

```mermaid
sequenceDiagram
  participant U as Browser
  participant W as web (BFF)
  participant A as api
  participant F as File volume
  participant Q as Redis/BullMQ
  participant K as worker
  participant AI as ai service
  U->>W: multipart upload (≤10 MB)
  W->>A: stream to POST /documents/upload (bearer, Idempotency-Key)
  A->>F: stream to tenant/<id>/<uuid>, compute sha256
  A->>A: verify magic bytes, dedupe by (tenant, sha256)
  A->>Q: enqueue extraction {documentId, tenantId, traceparent}
  A-->>U: 201 status=queued
  K->>Q: take job
  K->>F: read file
  K->>AI: POST /extract (multipart, service token, traceparent)
  AI->>AI: XML → parser | PDF/image → LLM + JSON Schema
  AI-->>K: invoice JSON + confidence + usage
  K->>K: validate (Zod) + business rules
  K->>K: one tenant transaction in Postgres: extraction row, status=needs_review, notification for the uploader (T6.5)
  K-->>U: Socket.IO document.updated (tenant room) + notification.created (user room) via Redis, then the UI reads again over REST
```

M2 builds this whole flow for **XML only** (vertical slice). M3 adds the LLM path for PDF/images to the same flow. The worker writes to Postgres itself, through the same `DocumentStateMachine` and tenant transaction as the API (§4.1); it never calls the API. A file of the wrong type or over 10 MB is refused while it streams (`415`/`413`), before any document row exists.

### 6.2 Question → cited answer

1. API asks the AI service to classify the question (the model sees the question only): **lookup** (RAG), **aggregate** (numbers) or **out of scope** (refused).
2. Lookup: hybrid retrieval (pgvector HNSW + Postgres full-text, fused with RRF) inside a transaction with `app.tenant_id` set (RLS) → AI service writes an answer that cites the numbered sources it was given → API verifies every citation is a chunk of this retrieval, or refuses.
3. Aggregate: LLM produces a **structured filter** (validated against a schema: supplier, date range, metric) → API runs a parameterized SQL query over the `current_*` views → the number goes to the web as data with the invoices used as citations, formatted by the web (T5.4: no model rewords it). The LLM never writes SQL.
   The whole outcome is decided before the SSE response starts (verify first, then stream).
4. In the read-only demo build (`DEMO_READ_ONLY=true`) no LLM is called, and Q&A is switched off: `qa:ask` is not among the demo's permissions (`apps/api/src/modules/auth/permissions.ts`), so the web hides `/ask`. ADR 0018 also plans precomputed answers for a published list of sample questions; they are not built (ADR 0018, update 2026-12-13). Q&A is shown in the video and runs on the local stack.

## 7. Deployment

| Environment | How | Cost |
|---|---|---|
| Local (default, always for development) | Windows + WSL2 Ubuntu + Docker Desktop: `pnpm infra:up` (Postgres+pgvector on port 5433, Redis on 6380, Keycloak dev mode), then `pnpm dev:stack` (migrations, then AI :8000, API :3001, worker, web :3000 in one terminal). `LLM_PROVIDER=fake` for offline work, tests and CI. | 0 |
| Public demo (**not deployed**) | Status 2026-12-13: Oracle Free Tier sign-up was refused twice (T4.7), so no VM exists. The production stack is rehearsed locally (`infra/prod/compose.rehearsal.yaml`), CI builds and pushes the images, and the deploy and backup jobs skip until a host is set; the demo is shown as a recorded video (ADR 0010, fallback in effect). The plan, ready to run on any Ubuntu VM with Docker: one Oracle Cloud **Always Free** VM (Ampere A1, ARM64, 2 OCPU / 12 GB), Ubuntu, Docker Compose (`infra/prod/compose.prod.yaml`), Caddy (automatic HTTPS), DuckDNS subdomain. Images built by CI for `linux/amd64` and `linux/arm64` on native runners and pushed to GHCR; a push to main deploys over SSH with a forced command, migrations as a separate step before the new app starts, expand/contract only (T7.5, runbook `docs/setup/ORACLE.md`). Until the VM exists the deploy job is skipped and the stack is rehearsed locally. `DEMO_READ_ONLY=true`. Keycloak production mode on its own database in the same Postgres. API, worker, AI, Postgres and Redis on an internal Docker network with no internet route. Files on the VM disk. | 0 (card verification at sign-up only; never upgrade to Pay-As-You-Go) |
| Fallback | If no Always Free capacity or the VM is reclaimed: rebuild from the runbook, else publish a recorded video demo. | 0 |
| CI | GitHub Actions on a public repository (standard runners are free for public repos): lint, types, unit, integration, e2e with the fake LLM, repo gates, supply chain (advisories, licences), secrets, Lighthouse; the eval gate with the real model when the extraction pipeline changes. SonarCloud (free for public repositories) analyses every pull request and its quality gate requires Security Rating A. | 0 |

Memory on the 12 GB VM. The earlier estimate (~2.5–3 GB) was too high: measured with `docker stats` in the T4.7 rehearsal, the idle stack uses ~1.1 GB (≈9%): Keycloak ~0.7 GB, Next.js ~0.12 GB, Postgres ~0.07 GB, API ~0.06 GB, AI ~0.05 GB, worker ~0.05 GB, Caddy ~0.03 GB, Redis ~0.01 GB. Keycloak therefore runs with a fixed, pre-touched 2 GB heap, which brings the containers to ~2.8 GB (≈23%) before the operating system; the figure on the VM itself is recorded in the T4.7 learning log.

Oracle may reclaim Always Free instances that are idle for 7 days (CPU p95 < 20%, network < 20%, and for A1 memory < 20%, all true). A read-only demo has little CPU or network load, so memory is the condition that keeps it above the line: the fixed Keycloak heap does that; A daily check fails when memory in use is under 22% (T7.5). Daily backups are encrypted with age on the VM and pulled by a scheduled workflow into a GitHub pre-release of this repo (data is synthetic); the VM holds only the public key. The reclaim check and the backup workflow are written and run once a VM exists; the backup and restore scripts are tested in CI (`scripts/prod-deploy.test.mjs`).

## 8. Document state machine

```mermaid
stateDiagram-v2
  [*] --> uploaded
  uploaded --> queued: validated
  uploaded --> rejected: bad type/size
  queued --> processing: worker picked
  processing --> needs_review: extracted
  processing --> queued: transient error (retry)
  processing --> failed: permanent error / retries exhausted
  failed --> queued: manual retry
  needs_review --> approved: accountant approves
  approved --> needs_review: reopened (new version)
  approved --> [*]
```

Only `DocumentStateMachine` may change `documents.status`. Every transition writes an audit entry. The table of allowed edges is `apps/api/src/modules/documents/domain/document-status.ts`; it matches this diagram.

`uploaded → rejected` is allowed by the machine but no code path takes it today: a bad type or size is refused while the file streams (§6.1), so no row is created and no document is ever `rejected`. The state stays in the machine and in the database check constraint (`apps/api/src/db/schema.ts`), unused.

## 9. Failure modes

| Failure | Expected behaviour | Verified in |
|---|---|---|
| LLM provider returns 429 | Queue paced to the plan's RPM/TPM; on a 429 the whole queue waits the provider's `Retry-After` (passed on by the AI service) and the job keeps its attempts; after 60 such waits a 429 counts as a failed attempt. Other failures: exponential backoff with full jitter; a circuit breaker holds the queue after 5 failures in a row from different documents (AI_PIPELINE.md §8) | T6.2 |
| LLM returns invalid JSON | Retry up to 2 times with the validation error; then `failed` with code | T3.1 |
| AI service down | Job retried with backoff; circuit breaker pauses queue (logged when it opens and when the probe closes it); no data loss. Q&A answers 503 `AI_SERVICE_UNAVAILABLE`, reads keep working | T2.9, T6.7 (drill: [failure-drill-v1](../reports/failure-drill-v1.md)) |
| Redis down | API returns 503 for upload/queue endpoints; reads from Postgres keep working; jobs resume after recovery. The rate limiter fails open for reads and writes (approve, reopen, retry) and closed for upload and Q&A (503 `RATE_LIMIT_UNAVAILABLE`), which spend the shared LLM quota (ADR 0012, T6.1). Redis keeps an append-only file fsynced every second, so a killed Redis loses at most about one second of queue writes (with RDB snapshots alone it lost every job since the last snapshot). Losing its disk loses the waiting jobs; nothing re-enqueues them yet (follow-up: reconciler) | T6.1, T6.7 |
| Realtime socket lost (API restart, Redis down, WebSocket blocked) | The web falls back to polling (list 5 s, detail 2 s) and reads again on reconnect; while connected it still polls every 30 s while a document is in flight, so an event lost after COMMIT (Redis down) costs at most that delay. A publish failure never fails the request or job that made the change | T6.4, T6.7 |
| Worker killed mid-job | Job becomes stalled and is retried (picked up within about 30 s of a worker starting); processing is idempotent by (document, version) | T6.7 |
| Duplicate upload | Same (tenant, sha256) returns the existing document | T2.3 |
| Two reviewers approve at once | Optimistic concurrency → second gets 409 | T3.5 |
| Free-tier quota exhausted | Jobs wait (limiter) then fail with a clear code. No free provider qualifies as a production fallback yet (ADR 0009); the OpenAI-compatible adapter lets one be switched on by configuration later | T6.2, T4.4 |
| Demo VM reclaimed / no capacity | Rebuild from runbook (< 1 h) using latest backup; otherwise video demo. "No capacity" is the current state (§7): video demo | T7.5 (rebuild rehearsed on a local VM: 157 s to a healthy app, `docs/learning/T7.5-task-notes.md`) |

## 10. Quality attributes

See `docs/product/NFR.md` for measurable targets, `docs/LEGAL.md` for data and licensing constraints, and `docs/architecture/adr/` for decisions.
