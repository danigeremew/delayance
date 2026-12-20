# Wordcraft upgrade verification — 2026-10-22

Upstream: `8e986366c7a5a261e058644a9446d4c73aa8a063` (0.9.0).
Previous integration: `04f6f53b8a4d8140c7bb62f949b0a6099a473da1` (0.6.1).
The original custom commit `6822fa7f` remains on the local upstream clone's `delayance` branch.
The clone is now clean on upstream `main`.

| Check                                                                   | Result                                                                                                                                 |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm wordcraft:prepare`                                                | Passed; only the isolated snapshot was modified                                                                                        |
| `pnpm wordcraft:build --revision origin/main`                           | Passed with Rust 1.95.0, WASM target, wasm-bindgen 0.2.129; candidate not published                                                    |
| `pnpm wordcraft:test`                                                   | 6 passed: checkout preservation, pin isolation, incompatibility, output rollback, publication/concurrency gating, failed-build cleanup |
| Wordcraft Playwright suite against final staged assets                  | 10 passed                                                                                                                              |
| `pnpm wordcraft:build`                                                  | Passed; published WASM checksum matches the tested candidate and `build.json` matches the pin                                          |
| `pnpm typecheck`                                                        | Passed                                                                                                                                 |
| `pnpm lint`                                                             | Passed                                                                                                                                 |
| `pnpm test`                                                             | Passed, including all 6 build-isolation tests                                                                                          |
| Formatting of changed JavaScript, JSON, Markdown and TypeScript         | Passed                                                                                                                                 |
| Rust formatting of both integration modules                             | Passed                                                                                                                                 |
| `git diff --check`                                                      | Passed                                                                                                                                 |
| `pnpm format:check`                                                     | Fails on 39 pre-existing files, none changed by this upgrade                                                                           |
| `pnpm test:e2e`                                                         | 40 passed                                                                                                                              |
| Native `cargo test --locked -p wordcraft-ui-egui --lib embedded::tests` | 7 passed                                                                                                                               |

An additional browser check with an empty `PLAYWRIGHT_WORDCRAFT_ASSETS_DIR` passed, confirming
that it uses the published editor.

Browser coverage includes real Rust/WASM DOCX import/export, bold round-trip, stale selection
rejection, origin-scoped host requests, WOPI saves and retries, read-only mode, conflicting locks,
page-exit lock release, shared chrome/sidebar resizing, native menu layering, and explicit inline
AI preview acceptance. Workspace and preview screenshots were visually inspected. Tests use
synthetic documents and deterministic provider replies rather than live AI calls.

The Rust toolchain used for verification was installed temporarily under `/tmp`; normal local
builds still require the prerequisites documented in the integration guide. A copy of the previous
published assets is retained locally at `.wordcraft/before-upgrade-public`.

Pulling upstream no longer merges Delayance changes into the upstream checkout. Compatibility
is still verified per revision; upstream API changes can require porting the external hook patch
or bridge. The currently accepted revision stays pinned until a candidate is checked and promoted.

## Startup performance verification — 2026-12-20

The benchmark measures from project or document link activation to the first typed character that
enables Undo. It uses Chromium 149.0.7827.55, Node 24.15.0, Next.js 15.5.20, an Intel i7-13700H,
and production-mode web builds on loopback. Both builds used the same local font fixture because
Google Fonts timed out during the build. The disposable API serves synthetic DOCX files of 995
and 53,681 bytes. The larger fixture has 1,200 paragraphs. A repeat open keeps the Chromium disk
cache, and each trial starts with a fresh profile. The browser's network emulation adds 80 ms
latency and caps download and upload throughput at 20 Mbps in the throttled profile.

### First accepted edit

| Profile        | Open                  | Baseline median / slowest | Brotli 5 median / slowest | Final Brotli 9 median / slowest |
| -------------- | --------------------- | ------------------------: | ------------------------: | ------------------------------: |
| Loopback       | Cold small DOCX       |         3.370 s / 3.923 s |         1.248 s / 1.762 s |               1.248 s / 2.543 s |
| Loopback       | Reopen small DOCX     |         1.216 s / 1.566 s |         1.159 s / 1.297 s |               1.237 s / 1.317 s |
| Loopback       | Switch to larger DOCX |         2.083 s / 2.622 s |         1.687 s / 2.207 s |               1.757 s / 2.045 s |
| 20 Mbps, 80 ms | Cold small DOCX       |       10.204 s / 10.868 s |         7.427 s / 7.729 s |               7.269 s / 7.750 s |
| 20 Mbps, 80 ms | Reopen small DOCX     |         2.083 s / 2.280 s |         1.777 s / 1.864 s |               1.858 s / 2.329 s |
| 20 Mbps, 80 ms | Switch to larger DOCX |         2.527 s / 2.919 s |         2.420 s / 2.607 s |               2.202 s / 2.504 s |

Each row has ten successful trials per build and zero timeouts. The final cold median improved
28.8% with throttling and 63.0% on loopback. The throttled cold result fell just short of the
30% target. Warm opens met the three-second target. Cold Chromium wire transfers were
17,601,055 bytes before, 12,491,305 bytes with Brotli 5, and 11,878,168 bytes with Brotli 9,
including response headers. The baseline's regular profile reused the body after revalidating.
The versioned asset recorded zero wire bytes on all reopens and switches and one WASM request per
open. Off-the-record contexts in an exploratory run fetched the asset again on repeat opens.
Cache reuse depends on the browser retaining the release.

The benchmark separates workspace mount, session, launcher, WASM streaming, WOPI reads, editor
handshake, document loaded and layout timings. On the throttled cold trials, the WASM request
started a median 844 ms after the project click in the control and about 410 ms in the final build.
Streaming instantiation can overlap transfer. A browser layout event can precede the first
accepted edit. The baseline's production CSS shortened a theme token that the host refused,
so the benchmark activates the document link through its DOM click handler to exercise the same
app navigation in both builds. The changed host expands shorthand color tokens before sending
visual layout to Wordcraft. Candidate browser checks overlapped some of the local measurements. After adding the focus and
lock-race regressions, one more trial per profile confirmed first edits and zero repeat WASM
wire bytes. The throttled rerun took 7.825 s cold, 1.668 s on reopen and 1.899 s on switch.

### WASM sizing

| Variant                                                       |  Raw bytes | gzip bytes |           Brotli bytes |
| ------------------------------------------------------------- | ---------: | ---------: | ---------------------: |
| Control payload                                               | 57,249,866 | 17,559,929 | 13,228,234 (quality 5) |
| Binding output with debugging sections removed                | 53,762,713 | 16,689,175 | 12,490,927 (quality 5) |
| Binding output with debugging sections removed                | 53,762,713 | 16,689,175 | 11,877,790 (quality 9) |
| Binaryen 128 `-Oz --strip-debug --strip-producers` experiment | 45,885,433 | 17,049,963 | 13,139,059 (quality 5) |

The shipped wasm-bindgen flags remove the optional name and producers sections. The generated JS
matched the control byte for byte. Brotli quality 7 produced 12,091,498 bytes in about 4.5 seconds.
Quality 9 saved another 213,708 bytes in about 7 seconds total. The locally built release uses
quality 9. Binaryen's optimization produced a larger compressed response than symbol removal
alone. Both upstream revisions use Rust `opt-level = 3`, thin LTO and 16 codegen units, and the
build retains that profile. Repeat opens were under three seconds with a new iframe, so editor
reuse was left out of this change.

### Upstream candidate

The supported pin is `8e986366c7a5a261e058644a9446d4c73aa8a063`. Candidate
`7e1da8bae68c229c6bb07590607f3290e4400c5a` (0.21.0) was prepared and built with Rust 1.95.0
and wasm-bindgen 0.2.129 in an isolated snapshot. A shallow fetch of the exact locked HarfBuzz
revision recovered an interrupted dependency download. The adapted overlay is available locally
under `.wordcraft/perf-upgrade/integrations/wordcraft/`. The upstream checkout stayed clean.

The candidate produced 163,521,370 bytes of raw WASM and 26,647,175 bytes at Brotli quality 9.
That is 2.24 times the supported release's Brotli transfer. The staged binding also generated a
JS module under `snippets/`, which is now versioned, compressed and served alongside the main
binding. The first browser substitution run closed Chromium while fulfilling the staged assets
through Playwright. Serving the candidate over ordinary loopback HTTP allowed the tests to run.

The candidate passed 12 browser tests, including scoped loading, stale-range rejection, read-only
editing protections, lock conflict and retry, saves, and explicit AI accept and discard. Three
checks failed. The native menu layering assertion did not find the expected overlay, the
coordinate-driven ribbon formatting test saved the edited text without the expected bold flag,
and the page-exit test timed out waiting for Save to re-enable after reload. One throttled
candidate trial took 16.694 s cold, 4.332 s on reopen and 4.889 s on document switch. It reused
the WASM body on both repeat opens. The candidate stayed staged because of the larger
transfer, slower startup and integration results.

All results are from local loopback. Public network speed, edge caching and production capacity
remain for the post-review measurements.

### Final checks

- `pnpm wordcraft:prepare`, `pnpm wordcraft:test`, `pnpm typecheck`, `pnpm lint` and `pnpm test`
  passed. The focused build suite has seven tests.
- `pnpm test:e2e --workers=1` passed 53 tests against a local production app, API, worker,
  PostgreSQL and Redis. The two opt-in benchmark cases were skipped by that command and run
  separately. The real editor cases covered version rechecks, fast reopen and lock release,
  read-only conflicts, save retries, DOCX formatting, and both AI preview decisions.
- `pnpm format:check` reported the same 40 warnings as the baseline checkout. Formatting of the
  changed files and `git diff --check` passed.
- The final and previous WASM releases both returned immutable Brotli responses over loopback.
  The regular browser tests checked decoded integrity and identity and gzip negotiation, as well
  as launcher revalidation, missing assets, and retry after a 90-second startup timeout.

Sanitized timing samples are available locally under `.wordcraft/performance-results/`.

## Follow-up review verification — 2026-12-20

### Issues confirmed and fixed

- **Startup failure after back/forward restoration.** A failed startup set `startupFailed` and
  aborted the session's `AbortController`. A restored page (`pageshow` with `persisted`) cleared
  `suspended`, but the aborted controller and `startupFailed` flag stayed, so the handler ignored
  every message and no request could succeed. Restoring a failed editor now replaces it with a
  fresh editor and session through the retry path. The visible Retry button already did the same.
  A restored page that had not failed keeps its session. The regression tests replay `pagehide` and
  `pageshow` events because headless Chromium disables the real back/forward cache.
- **Unbounded release growth.** Publication now prunes `releases/` after the launcher and manifest
  switch, with `WORDCRAFT_RELEASE_KEEP` (3) and `WORDCRAFT_RELEASE_MIN_AGE_HOURS` (168). See the
  [integration guide](README.md#release-retention). Fifteen build tests cover the policy, invalid
  settings, a missing active release, non-release entries, failed publication and idempotent
  republication.
- **Authentication test change.** The earlier edit waited for a `POST /auth/refresh` response on
  `/login`. That request only exists when `GET /auth/me` returns 401, so with the API absent the
  test hung until timeout. The race it targeted is real (the session-restore refresh can land after
  the SSO click and be counted). The test now stubs both endpoints, waits for the refresh, asserts
  it was the only auth request, then asserts that clicking Google and Microsoft sends nothing.
  Coverage is unchanged and the test passed three consecutive runs.
- **Benchmark validity.** The old benchmark activated links with a DOM `click()` and typed one
  character without checking where it went. It now uses real pointer clicks, types a unique token,
  saves, and verifies the token in the saved DOCX of the opened document only. It fails on any
  open with more than one WASM request.

The review of the warm-up, launcher, asset route and editor effect found no further confirmed
defects. One accepted limitation: a warm-up that fails or returns non-OK status is followed by one
ordinary download by the launcher, which the new test covers.

### New regression tests

`wordcraft-performance.spec.ts` now also contains seven behavioural tests that use a persistent
Chromium profile (an incognito context does not retain the 11 MB asset): typed text reaching the
opened document with one WASM transfer across a document switch, cached reopen, data-saving
preference (no manifest request), warm-up when allowed, failed warm-up fallback, persistent
failure with Retry, and rapid document switching ending with only the visible document locked.
They need the API port for their loopback fixture and skip themselves while the real API runs.

### Ten-trial benchmark (first accepted character, final implementation)

| Profile        | Open                  | Original baseline | Previous final | This run median / slowest | WASM wire bytes |
| -------------- | --------------------- | ----------------: | -------------: | ------------------------: | --------------: |
| Loopback       | Cold small DOCX       |           3.370 s |        1.248 s |         1.166 s / 1.334 s |      11,878,168 |
| Loopback       | Reopen small DOCX     |           1.216 s |        1.237 s |         1.212 s / 1.340 s |               0 |
| Loopback       | Switch to larger DOCX |           2.083 s |        1.757 s |         1.525 s / 1.790 s |               0 |
| 20 Mbps, 80 ms | Cold small DOCX       |          10.204 s |        7.269 s |         7.878 s / 8.185 s |      11,878,168 |
| 20 Mbps, 80 ms | Reopen small DOCX     |           2.083 s |        1.858 s |         1.637 s / 1.760 s |               0 |
| 20 Mbps, 80 ms | Switch to larger DOCX |           2.527 s |        2.202 s |         1.949 s / 2.084 s |               0 |

All sixty trials passed with no timeouts, no duplicate WASM requests and typed text found in the
intended document. Throttled cold start is 22.8% faster than the original baseline but 8.4%
slower than the previous final run, and short of the 30% target. The harness changed between
runs (trusted pointer clicks with Playwright actionability checks instead of a DOM click), so this
difference is not attributed to the product code; no application change touched the cold path. An
interim run that timed the whole token instead of the first character read 1.97 s / 8.86 s cold
and is not comparable.

### Checks

- `pnpm wordcraft:test`: 17 passed (7 existing, 10 new).
- `pnpm typecheck`, `pnpm lint`, `pnpm test`: passed.
- `pnpm format:check`: 39 pre-existing warnings in files this work did not touch (baseline had
  40); the changed files are clean.
- `pnpm test:e2e --workers=1` with the production web build, API, worker, PostgreSQL and Redis:
  55 passed, 9 skipped (2 benchmark cases, 7 loopback tests that need the API port). With the
  API stopped, `wordcraft-performance.spec.ts` ran the 7 loopback tests: all passed. Without the
  API, 11 existing tests that need it fail; that is an environment gap, not a regression.

### Cold-start target follow-up (Brotli 11)

The throttled cold start needs 7.14 s or less to reach the 30% target against the 10.204 s
baseline. The previous final build (7.878 s) fell short. Of the safe options evaluated on the 53.8 MB
WASM, Brotli 11 with a 16 MB window produced 9,562,486 bytes (-19.5% against Brotli 9) in
164 s of build time, and zstd level 19 produced 10,308,502 bytes (-13.2%) but needs a new
negotiated variant and has narrower browser support, so it was not adopted. Rust profile and
`wasm-opt` changes were not pursued: `wasm-opt` is not installed, and profile changes alter
runtime behaviour and need a fidelity review of their own.

The build now defaults to Brotli 11 (`WORDCRAFT_BROTLI_QUALITY`). `cargo` could not fetch the
pinned `craft-libs` git dependency in the local toolchain home, so the new release was packaged
from the identical compiled `wordcraft.js`, `wordcraft_bg.wasm`, icon and generated modules of the
previous release using the same `versionAssets`, `makeLauncher` and `publishRelease` code, not
through a fresh `cargo` compile. A full `pnpm wordcraft:build` with the new code is therefore
still to be exercised by the reviewer. Release `60c2efde…` is published; the three earlier
releases were retained by the seven-day window as designed.

Two further ten-trial runs on the new release (wire transfer 9,562,863 bytes cold, 0 on every
reopen and switch, no failures, no duplicate downloads):

| Profile        | Open   | Run 1 median / slowest | Run 2 median / slowest |
| -------------- | ------ | ---------------------: | ---------------------: |
| Loopback       | Cold   |          2.152 / 2.233 |          2.173 / 2.273 |
| Loopback       | Reopen |          1.885 / 2.089 |          1.806 / 2.205 |
| Loopback       | Switch |          2.858 / 3.012 |          2.922 / 3.346 |
| 20 Mbps, 80 ms | Cold   |          7.675 / 7.791 |          7.762 / 7.975 |
| 20 Mbps, 80 ms | Reopen |          2.548 / 2.648 |          2.645 / 3.009 |
| 20 Mbps, 80 ms | Switch |          3.019 / 3.197 |          3.086 / 3.346 |

These runs are not comparable with the earlier table. The machine was loaded (load average 3.6 to
5.2, with a video player running), and warm opens that do not depend on transfer were about 0.9 s
slower than in the quiet run (reopen 1.64 s then, 2.55 s and 2.64 s now). The measured throttled
cold median of 7.68 s and 7.76 s is 24.8% and 23.9% faster than the baseline. The 30% target is
**not demonstrated**. Subtracting the extra warm-open time suggests about 7 s on a quiet machine,
which would meet it, but that is an estimate and needs a rerun without competing load.

### Independent local verification on 2026-12-20

The pinned source build succeeded with Rust 1.95.0, wasm-bindgen 0.2.129 and a new Cargo
target directory. The local Cargo cache originally contained only the candidate's craft-libs
revision. Fetching the two exact locked commits (`c3487320` and `d27646a5`) into that cache
resolved the krilla dependency error. The normal `pnpm wordcraft:build` completed using
`CARGO_NET_GIT_FETCH_WITH_CLI=true` and four build jobs. The lockfile and pin stayed intact.

Release `39a8e044fbe463b6c78cafd8c017d097a64eeec610a2849eae7a4e7a1523706e` contains
53,812,130 raw WASM bytes, 16,686,226 gzip bytes and 9,565,380 Brotli bytes. Both variants
decoded byte-for-byte to this build's raw WASM. This fresh build differs from the earlier
repack, so the measurements below apply specifically to this release.

Headless Chromium ran against the production-mode local web build with the local font fallback,
a fixture API and one worker. The one-minute load average was 0.76 at launch. Each case used
ten trials. Times run from link activation to the first accepted edit, with the typed token
subsequently verified in the saved DOCX. All 60 opens succeeded without duplicate WASM requests.

| Network         | Case   | Median (ms) | Slowest (ms) | WASM wire bytes per open |
| --------------- | ------ | ----------: | -----------: | -----------------------: |
| Loopback        | Cold   |       2,244 |        2,484 |                9,565,757 |
| Loopback        | Reopen |       2,190 |        2,773 |                        0 |
| Loopback        | Switch |       3,096 |        3,429 |                        0 |
| 20 Mbps / 80 ms | Cold   |     8,114.5 |        8,514 |                9,565,757 |
| 20 Mbps / 80 ms | Reopen |       2,946 |        3,255 |                        0 |
| 20 Mbps / 80 ms | Switch |       3,197 |        3,715 |                        0 |

The small-document cached median met the three-second goal. The throttled cold median was
20.5% below the historical 10,203.5 ms baseline and missed the 30% goal. The historical test
used DOM activation and a different edit check, so this comparison cannot isolate the effect of
compression. Median throttled cold WASM completion was 6,147.5 ms after activation. The median
document-loaded event occurred at 6,979 ms. Local samples are in
`.wordcraft/performance-results/review-39a8e044.jsonl`.

The 17 build tests passed. Uncached typecheck, lint and unit checks passed. The full headless
suite passed 55 tests with the local API running. The seven loopback cases and two opt-in
benchmarks skipped in that configuration all passed separately, covering all 64 cases. The
repository formatting check reported 40 warnings outside the change set.
