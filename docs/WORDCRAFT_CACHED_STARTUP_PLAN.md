# Faster cached Wordcraft opens

Implement and verify this follow-up to the [startup plan](WORDCRAFT_PERFORMANCE_PLAN.md) locally. Read [AGENTS.md](../AGENTS.md) and the relevant project docs first. Keep all changes uncommitted. No push, deployment, SSH, production requests, remote infrastructure changes or Cloudflare access. Use headless Playwright and local test data only. Keep the supported Wordcraft pin and upstream checkout intact.

## Baseline and goals

Release `39a8e044` at commit `4b09fec` served all 12 measured warm opens from browser disk cache. Six production project reopens averaged 5.17 seconds to the first detected edit. Six switches between small documents averaged 3.08 seconds. Aim for under 2.5 seconds and 1.5 seconds respectively. Local measurements can demonstrate improvements under controlled conditions. Production confirmation comes after review.

| Mean elapsed time by sequential stage | Project reopen | Switch |
| ------------------------------------- | -------------: | -----: |
| Click to session request              |       1,827 ms | 285 ms |
| Session request to iframe start       |         778 ms | 817 ms |
| Iframe start to editor ready          |         456 ms | 546 ms |
| Remaining document preparation        |         476 ms | 225 ms |
| Lock acquisition                      |         536 ms | 465 ms |
| Version recheck and handoff           |         475 ms | 243 ms |
| Handoff to document loaded            |          34 ms |  24 ms |
| Focus, typing and edit detection      |         588 ms | 479 ms |

The final interval includes automation overhead. Document fetching overlaps editor startup. CORS preflights are already included. Browser timings combine network and backend work. The optional sanitized local trace is under `.wordcraft/performance-results/production-cached-trace.json`.

## 1. Capture a comparable local baseline

Before edits, run the existing [benchmark](../apps/web/e2e/wordcraft-performance.spec.ts) against a production-mode local web build. Follow [setup](SETUP.md). Use persistent headless Chromium, one worker, real clicks, the same fonts and fixtures, and ten trials per case on loopback and at 20 Mbps / 80 ms. Keep identical instrumentation for before and after.

Add a small-to-small switch case alongside the existing large DOCX case. Record project click, session start, iframe start, frame ready, metadata and contents reads, lock, version check, handoff, document loaded, actual keydown and first detected edit. Count duplicate requests, OPTIONS and WASM wire bytes. Strip credentials, document contents and sensitive URLs from logs. Verify saved edits reach only the intended fixture.

The benchmark uses a fixture API. Also exercise the real local API, worker, PostgreSQL and Redis with synthetic projects to measure backend and CORS changes. Keep fixture and real API results separate.

## 2. Remove the project redirect from the common path

Every measured reopen fetched the document list twice. Inspect the projects service, dashboard links, project redirect page and document workspace.

- Include an optional authorized default document ID in the projects response using a batched query. Match the current most-recently-updated ordering and visibility rules, including ties. Avoid per-project queries. Update shared schemas and consumers.
- Link directly to that document when available. Preserve existing project URLs, empty projects and new-project creation. Handle missing or stale IDs without redirect loops or exposing unauthorized data. Preserve API authorization on every document open.
- Load the sidebar list once on the common path. Reuse or deduplicate in-flight reads where appropriate. Preserve refresh after edits, uploads and document creation. Keep the existing warm-up working when bypassing the redirect.

## 3. Shorten the authorized document-opening sequence

Trace the Wordcraft editor, office controller and office service. Prefer the smallest compatible change that removes measured round trips. Evaluate returning verified version metadata with the authenticated contents response and the current version with a successful lock response. Keep the existing metadata fallback for older clients and servers. Consider a combined endpoint only if it provides a measurable additional benefit.

- Bind the version to the exact bytes read. Obtain the authoritative version after acquiring the lock. Refetch on mismatch before allowing edits. Never assume the prefetched copy stayed current.
- Preserve role and tenant checks, scoped sessions, read-only behavior, conflict handling, lock renewal and release, immutable saves and explicit AI approval. Handle cancellation, stale messages, failed startup and rapid navigation without leaking locks or document state.
- Keep public editor startup parallel with authorized document retrieval. Measure earlier initialization while preserving data-saving preferences, single-download behavior, retry and back/forward recovery.

## 4. Reduce cross-origin overhead

The traces showed three preflights per reopen and two per switch. Inspect the API CORS settings and web request headers. Avoid unnecessary headers on bodyless requests where safe. Test a bounded preflight cache lifetime with the existing allowed origins, credentials and required headers. Count actual preflights across fresh WOPI session URLs. Keep private responses out of shared caches.

Evaluate same-origin API routing locally only if preflights remain significant. Document cookie paths, origin validation, auth refresh, WOPI and rollback implications before proposing infrastructure work. Defer persistent iframe reuse unless traces show substantial remaining initialization cost and safe state isolation can be demonstrated.

## 5. Review checkpoint

Test direct and fallback routing, empty and stale projects, denied access, concurrent saves during prefetch, read-only conflicts, lock cleanup, save/reopen, AI preview decisions and cache reuse. Run focused tests plus `pnpm wordcraft:test`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm format:check` and `pnpm test:e2e --workers=1`. Run loopback cases separately with the local API port free. Account for every skip.

Report changed files, before/after means and medians, slowest runs, request counts, timeouts, correctness checks and remaining risks. Identify any blockers and distinguish measured gains from estimates. Leave the diff for review and stop local services you started.
