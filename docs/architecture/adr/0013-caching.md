# ADR 0013: Caching: cache-aside for reads and result cache by file hash

- Status: Accepted
- Date: 2026-10-11

## Context
Dashboard and list queries repeat; identical files re-uploaded across time would waste LLM calls.

## Options considered
1. No cache
2. HTTP caching only
3. Cache-aside in Redis
4. Materialized views

## Decision criteria
- Correctness (tenant isolation)
- Invalidation complexity
- Cost savings

## Decision
Cache-aside in Redis with tenant in every key and short TTL + explicit invalidation on writes; extraction result cache keyed by (content_hash, model, prompt_version).

## Consequences
- + Fewer LLM calls, faster dashboards
- − Invalidation bugs possible (tests required)
- − Stampede risk mitigated with request coalescing

## Revisit when
If cache hit rate measured in T6.3 is low, remove the read cache.

## Update 2026-12-13 (T8.2): as built in T6.3
The decision stands. What was built, and what it adds to the text above:
- The extraction result key also holds the tenant and the AI service's `pipelineVersion` (`apps/api/src/modules/cache/domain/cache-keys.ts`): the tenant so that a cache hit cannot tell one tenant that another uploaded the same file (a side channel through latency or a zero cost), the pipeline version so that a change to PDF rendering or image cleaning does not serve old results (Phát sinh T4.1b). Its hit rate is low on purpose: `UNIQUE (tenant_id, content_hash)` already returns the existing document for a repeated upload, so the cache answers only a retry after a failed database write and a duplicated job delivery.
- Reads (document list 30 s, dashboard 60 s, with jitter) are invalidated by a per-tenant generation counter bumped after COMMIT, and concurrent misses on one key share one query (coalescing).
- What T6.3 measured at 1,000 documents: a hit costs 5.2–6.3 ms at the service against 6.8–12.4 ms from the database, about 2.5 ms off the list's p50, because the tenant transaction is still opened for every request (`docs/learning/T6.3-task-notes.md`; the ranges are in the T6.3 row of Phát sinh, `docs/plan/TASKS.md`, 2026-11-15). No hit rate of the read cache under real use exists yet; "Revisit when" still applies once there is one.
