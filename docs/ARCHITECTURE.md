# Delayance Architecture

## Overview

Delayance is an AI Document Workspace built as a **modular monolith** in a pnpm + Turborepo monorepo.

Applications may run as separate processes but share one codebase with clear package boundaries.

## Applications

| App                  | Role                                         |
| -------------------- | -------------------------------------------- |
| `apps/web`           | Next.js UI                                   |
| `apps/api`           | NestJS REST API (+ WebSockets later)         |
| `apps/worker`        | BullMQ background jobs                       |
| `apps/collaboration` | Placeholder for future Yjs real-time editing |

## Packages

| Package             | Role                                                                        |
| ------------------- | --------------------------------------------------------------------------- |
| `document-model`    | Versioned document-analysis schema for AI, search, outline, and health      |
| `document-engine`   | Analysis traversal, citation/reference checks, health rules, and locations  |
| `docx-engine`       | DOCX analysis extraction, compatibility inspection, and blank-DOCX creation |
| `ai-core`           | Provider-independent prompts, context packing, provider contract            |
| `provider-adapters` | Provider adapters: structured output, streaming, retries                    |
| `design-system`     | App theme tokens (separate from document template styles)                   |
| `shared-types`      | Cross-cutting TypeScript types                                              |
| `validation`        | Shared Zod schemas                                                          |

## Data plane

- **Local PostgreSQL** (+ JSONB, pgvector) — relational metadata, analysis, and workflow state
- **Redis** — BullMQ queues, WOPI editing locks, one-time password reset tokens
- **Local filesystem** — private immutable files in `STORAGE_DIR`, shared by API and worker
- **Local auth** — salted scrypt password hashes in PostgreSQL; 15-minute HS256 access tokens tied to revocable database sessions; opaque rotating refresh tokens in a persistent HttpOnly cookie with a fixed 24-hour session deadline. Accounts and sessions survive application restarts in PostgreSQL. No external identity service is required.

Protected routes return HTTP 401 when a bearer token is missing so the web client can restore its session using the refresh cookie. The home dashboard waits for this session check before requesting projects.

## Core rules

### Canonical document model

Editable documents are DOCX files in isolated, content-addressed local file storage. Wordcraft is the sole browser editor and owns editing, formatting, pagination and DOCX import/export; PostgreSQL keeps metadata and Delayance's extracted analysis representation.

The shared workspace lives in a persistent Next.js layout under the project documents route. Switching documents retains the project header, document list, and sidebar containers; only document-specific editor and intelligence sessions restart. Editor loading stays within the center region, retaining the last sidebar geometry. Sidebar navigation saves pending edits through WOPI before leaving; failed saves keep the current document open. Each editor state is scoped to its document so old callbacks cannot control the next document. The shared workspace places Wordcraft’s native ribbon and status bar across the app beneath Delayance’s header. The embedded Rust layout reserves host sidebar widths; validated geometry and overlay messages clip the iframe so React panels remain interactive and native menus/dialogs appear above them. Header history and command search dispatch through the existing narrow command bridge.

The upstream Wordcraft clone remains clean. Delayance owns its bridge, embedded UI, compatibility patch and pinned revision under `integrations/wordcraft/`; preparation exports a separate ignored `.wordcraft/` snapshot and applies the overlay there. Candidate upgrades compile separately before the supported pin and published assets change. Upstream API changes can still require adapting the overlay.

Its host bridge uses authorized WOPI sessions, locks, immutable DOCX storage, version creation, analysis, and AI acceptance. Native range handles include the document revision and selection positions. No database document model or direct provider writes are added. See [Wordcraft integration](../integrations/wordcraft/README.md) for build steps and limitations. PostgreSQL runs as a local service; Compose starts only Redis.

### AI credentials

Gemini account keys are encrypted in PostgreSQL on the user record and resolved using the authenticated requesting user ID for settings, connection tests, intent classification, and AI generation. Account keys take precedence over existing project keys and the server default. Project authorization and local-only policy checks still apply; another project member never inherits a user's account key. Model and policy remain project settings. The browser receives key-presence flags only.

### AI safety

AI providers must never write document content directly to the database.

Pipeline: text proposal → revision/permission validation → preview → accept/reject → editor bridge → WOPI save/version history.

The Wordcraft sidebar uses the office AI endpoint, which extracts context from the current immutable DOCX and stores validated `office-text` revisions in proposal metadata. Ask/Review generate answers without revisions; Edit/Write capture the native caret or selection before generation and stage a highlighted preview in Wordcraft. A separate provisional session renders the text while the original session (including selection, revision and undo history) remains intact. Native ✓/✕ controls send origin-checked decisions to the host; no preview bytes can be saved. Acceptance authorizes through the API before restoring the original session and inserting the text once. Discard restores the original session without saving. The assistant stays mounted when hidden so it continues handling preview decisions. Acceptance verifies a user-scoped writable WOPI session and the original file hash/version before Wordcraft applies the revision to its validated native selection. Completion checks the newly saved DOCX before marking a proposal accepted.

Besides text, the AI can return operations: Wordcraft commands from an allowed list (`ai-core/office-commands.ts`), each with its settings and the place it applies to. The API checks the command, the place and the role, and stores them as one `office-actions` revision with a readable label per operation. `integrations/wordcraft/actions.rs` finds the places by paragraph text or by table and object number, runs the commands on the preview copy, and on acceptance runs them again on the document as one undo step. If Wordcraft refuses a setting, its message goes back to the AI once. The AI reads paragraph formatting, style names and the text of the project's other documents, which it cannot change. The reasons behind the list are in `AI_COMMANDS.md`.

The office AI endpoint streams the answer as server-sent events when asked to (`Accept: text/event-stream`); document text is previewed only once it is complete and validated. Closing the connection cancels the provider call and stores nothing. Rate limits and outages are retried twice with backoff, each user may run two requests at once (counted in Redis), and `ai_requests` records provider, model, token counts, duration and error type for every turn, never content.

Chats and proposals are private to their author: every list, read, change and acceptance filters on the creating user. Each office request sends the current saved document once, followed by the chat's earlier turns (with whether each proposal was accepted, discarded or not applied) and then the new instruction. Older turns are reduced to a list of requests.

`packages/provider-adapters` holds one adapter per provider behind the `AiProvider` interface in `ai-core`, with a common `ProviderError` and a registry. Adapters translate and hold no document logic. Every structured reply is validated with Zod and gets one repair attempt. Requests to a user-supplied server are checked against the address actually connected to.

In Auto mode one structured reply states the action (answer, edit, write, review or a clarifying question); the API offers only the actions the user's role allows and checks the result again. Paragraphs are numbered in the prompt. An edit with nothing selected names one contiguous run of them, the API stores their exact text and which repeat it is, and the editor selects that passage before showing the usual preview.

### Deterministic document processing

Numbering, TOC, cross-references, DOCX/PDF, version history, and validation are handled by normal program logic — never by AI.

## Phase status

Phases 0–8 implemented for v1 exit criteria: document core, workspace editor, DOCX/PDF jobs, AI Ask/Edit/Write/Review with accept/reject, sources with FTS/pgvector/citations, health panel, contributor section workflows, Playwright E2E, and docs. Post-v1 items live in [REMAINING_WORK.md](./REMAINING_WORK.md).
