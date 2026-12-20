# Wordcraft startup performance plan

Measure from the project click to the first successful edit. Delayance paints its workspace while the Wordcraft iframe downloads and starts the browser WASM editor. The placeholder can appear long before typing works.

**Current scope** — Implement and test phases 1–4 locally. Phase 5 depends on measurements. Leave deployment, SSH, production services and Cloudflare for phase 6 after code review. Follow [AGENTS.md](../AGENTS.md) and the [integration guide](../integrations/wordcraft/README.md). Preserve unrelated work and keep the upstream checkout clean.

## Evidence and targets

The origin served 57.25 MB of WASM locally in 1.18 seconds. One public gzip request received 2.88 MB in 45 seconds before the test stopped. Cloudflare reported `DYNAMIC`. The browser received `max-age=0`, and the origin honored conditional revalidation with 304. A cached open can still pay for a round trip, initialization and layout. The sample suggests a transfer bottleneck on cold opens. It does not establish the cause of slow repeat opens.

The shared VPS had 1.6 GiB available out of 7.8 GiB, no swap and about 80% idle CPU during sampling. Build locally or in CI. Production capacity decisions need measurements under load.

Proposed goals for a small DOCX on the usual connection are a cached median below three seconds, zero repeat WASM body transfers while that release stays cached, and a 30% reduction in cold median. Compare identical conditions and report timeouts separately. Local results cannot establish public download speed.

## 1. Establish a reproducible baseline

- Use Playwright, a production-mode local build and disposable small and large DOCX fixtures. Test a fresh browser cache, a cached reopen and switching documents. Aim for ten runs per case. Record environment, run count, median, slowest run, failures and transferred bytes. Include a repeatable throttled profile.
- Trace workspace paint, session creation, launcher check, iframe navigation, WASM fetch, compilation and initialization where observable, document fetch, lock acquisition, layout and first accepted input. Record overlapping intervals separately. Keep session URLs, tokens and document text out of logs and shared traces.
- Track the current 90-second startup timeout. Verify missing assets, slow loading and retry behavior. Keep the baseline for comparison after each phase.

## 2. Upgrade Wordcraft in isolation

- Compare the supported pin `8e986366c` with the already fetched candidate `7e1da8bae`. Resolve the full candidate SHA and follow the [staged upgrade workflow](../integrations/wordcraft/README.md#updating-upstream-safely). Use `pnpm wordcraft:prepare --revision <SHA>` and `pnpm wordcraft:build --revision <SHA>`. Adapt the integration patch in a disposable snapshot and match wasm-bindgen to Cargo.lock.
- Run `pnpm wordcraft:test`. Set `PLAYWRIGHT_WORDCRAFT_ASSETS_DIR` to the staged absolute asset directory for `pnpm --filter @delayance/web test:e2e wordcraft.spec.ts`. Verify real editor startup, read-only access, lock conflicts, save/reopen, version creation and AI preview, acceptance and rejection.
- Compare size and startup against the control. Promote a verified candidate locally through the pin and normal build workflow. If blocked, retain the working pin, document the blocker and continue independent optimizations. Keep upgrade and delivery changes separately reviewable.

## 3. Make static assets reusable

- Generate a release path based on the final asset contents, including integration changes. Keep JS and WASM paired. Use one source for launcher, preload and runtime URLs. Keep the launcher or manifest revalidatable. Verify old tabs and a version change locally.
- In the application, scope `Cache-Control: public, max-age=31536000, immutable` to versioned public editor assets only. Test actual production-mode responses. Exclude mutable HTML, sessions, API, WOPI and all private files from shared caching.
- Benchmark build-time Brotli and gzip. Measure raw and encoded bytes. Verify decoded integrity, MIME type `application/wasm`, encoding negotiation, fallback and `Vary: Accept-Encoding` where the app serves compressed variants. Defer proxy configuration. Keep generated outputs out of the diff.

## 4. Start loading earlier

- Warm public assets on likely project open. Respect data-saving preferences and avoid downloading a large editor for unrelated visits. Match the iframe's actual request URL, credentials and fetch mode. Verify a single WASM transfer and measure workspace responsiveness.
- In [WordcraftEditor](../apps/web/src/components/wordcraft-editor.tsx), address the preliminary launcher fetch that delays iframe navigation. Register handlers before navigation and preserve actionable startup errors, timeout, cleanup and retry. Show meaningful loading stages where observable.
- Authorized DOCX preparation already overlaps iframe startup. Preserve that overlap, the ready handshake, lock checks and version recheck. Test rapid navigation, stale messages, failed loads and duplicate requests.

## 5. Follow the remaining measured bottleneck

- If transfer dominates, compare Rust release profiles, symbol stripping, link-time optimization and wasm-opt. Check compressed bytes, startup, typing and document fidelity before keeping changes.
- If warm initialization dominates, prototype reuse of one editor only if safe. Resolve pending edits and previews, release the old lock, clear document state, selection, history and handles, and require a fresh authorized session. Test failed saves, rapid switches, logout and memory across 20 opens. Fall back to a fresh iframe if isolation is uncertain.

## Local review checkpoint

Run focused tests and the repository checks `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm format:check` and `pnpm test:e2e`. Update relevant documentation and regression tests. Report changed files, supported revision, before/after measurements, exact failures, skipped checks and remaining work by phase. Leave the local diff for review.

## 6. After review — production delivery and capacity

1. Verify zone permissions and existing Cloudflare rules. Upload versioned assets before switching the launcher and retain the previous release. Restrict edge caching to the web hostname and versioned public editor assets. Verify repeated GETs at the same edge yield HIT, correct compression and no private caching.
2. Repeat cold, warm and switching benchmarks on the usual connection and a second network. Check version transitions and browser reuse. Track memory pressure, OOM events, CPU, disk waits and origin latency during opens and Odoo peaks. Consider service limits or swap only with evidence of pressure.
3. Roll out upgrade, delivery and startup changes separately. Compare each with baseline. For save, lock or isolation failures, immediately restore the previous launcher and build. Revert the specific cache rule if delivery regresses.

## Big picture

Make the editor ready sooner by starting its download earlier and letting the browser reuse it. Test the new Wordcraft version separately so we can tell which changes help. If reopening still feels slow, measure what the browser repeats before adding complexity. Review the code before changing production or spending money on server capacity.
