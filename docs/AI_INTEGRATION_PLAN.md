# AI integration plan

Status: steps 1-4 implemented by 2026-12-23 and step 5 on 2026-12-24; none has been tried against a
live provider. Step 2 uses fixed character budgets, lists older requests instead of storing a summary,
and makes chats private to their author. In step 3 the editor selects a passage by its paragraph
text, and tables cannot be targeted. In step 4 per-model context sizes were not added and the server
URL stayed in the project settings. In step 5 reply limits are set per mode, but no separate thinking
limit is set for OpenAI. Gemini 3 and later are asked to think at the `low` level. The old JSON-operation path
was removed without a production check, because the web app had no way left to reach it.

Goal: the assistant works on the open document, remembers the conversation, and behaves the same
whichever provider is configured. Gemini first, others added without touching document logic.

## 1. Why it does not work today

### Confirmed

1. **The AI is given an empty document.** `paragraphText` in `packages/docx-engine/src/analysis.ts`
   drops all text of a run that contains a line break. In the local database, two documents were
   used with the AI; after AI text was inserted, a saved file with 3,223 characters extracted as 0.
   It also drops number-only runs, link text and tracked insertions, and moves tables to the end.
   Outline, health and any other feature that reads the stored analysis are affected too.
2. **Inserted text is never marked as applied.** `office-complete` looks for the new text in that
   same extraction, does not find it, retries for about 20 seconds and fails. All 9 local Edit/Write
   proposals are still `pending`, although some of their text was saved in the document.
3. **AI paragraphs are inserted as line breaks.** `apply_text` in
   `integrations/wordcraft/embedded.rs` produces one paragraph with `<w:br/>` elements. That triggers
   problem 1 and makes headings and per-paragraph formatting impossible.
4. **There is no conversation memory.** `buildOfficeMessages` sends only the current instruction. The
   chat is saved and displayed, but never sent.
5. **Common requests are refused.** "Fix the grammar" resolves to Edit, which fails unless text is
   selected. "Make this better" always asks Edit or Write. "Translate this to Amharic" is treated as a
   question by the keyword rules.
6. **Only Gemini can work.** The provider is hard-coded in the adapter factory, settings schema, key
   column (`users.encrypted_gemini_api_key`), error text and panel.

### Not confirmed

The exact message seen in the latest attempt. The local database has no AI reply after 2026-10-21, so
a recent attempt either failed before a reply was stored or happened in another environment. A key,
quota or model error is still possible. Step 1 starts with the panel's **Test connection** button.

## 2. Target flow

```
panel -> POST message -> AssistantService
  1. authorize, load the saved DOCX and its version
  2. ContextBuilder: project memory, sources, document, chat history, selection, instruction
  3. provider adapter (Gemini | OpenAI | Anthropic | OpenAI-compatible)
  4. validate one structured result: answer, or a proposed change to an identified passage
  5. store the turn, then preview -> accept or discard -> editor -> WOPI save -> verify
```

The approval rules in `AGENTS.md` do not change: AI proposes text, the server validates it, the user
accepts it, and the editor applies it.

## 3. Steps

Each step is a separate reviewable change. Step 1 alone should make the assistant usable.

### Step 1 — Make it work with Gemini

- Rewrite extraction to walk the body in document order and cover line breaks, tabs, numbers, links,
  tracked insertions (not deletions), content controls and tables.
- Bump the analysis version and re-queue analysis for existing documents, so stored outlines are fixed.
- Insert AI text as real paragraphs through the Wordcraft bridge, still one undo step. This changes the
  overlay in `integrations/wordcraft/` and needs `pnpm wordcraft:build`; the upstream pin stays.
- When text was applied but cannot be verified, say so and offer a retry instead of leaving it pending.
- Return distinct errors for missing key, rejected key, quota, unavailable model, truncated reply and
  unreachable provider.

Done when: Ask answers from a multi-paragraph document; Write and Edit apply, save and show as
accepted; a second request sees the text the first one added.

### Step 2 — Conversation context

- Build history from the chat's stored turns, including whether each proposal was accepted, discarded
  or left pending. `ai_proposals` already holds the prompt, answer and proposed text, so no new
  message table is needed.
- Send the current saved document once, not a copy per turn. The document is the truth; history
  explains intent.
- Give each part a token budget based on the model's context size. Trim oldest turns first, into a
  short summary stored on the chat. For documents over budget, send the outline, the passage around the
  selection and matching sections, and tell the user the document was not sent whole. Today it is cut
  silently at 100,000 characters.
- Keep stable content first (rules, memory, sources, document), then history and instruction, which
  lets provider prompt caching work.

Done when: "make it shorter" after a draft works on that draft, and still works after a reload or a
change of model.

### Step 3 — Work without a manual selection

- Replace keyword routing and its extra AI call with one structured reply that states the action
  (answer, edit, write or review). Explicit modes in the panel still win. Role checks run on the
  returned action, so a viewer cannot get an edit.
- Number the paragraphs sent to the model. An edit names the paragraph it changes; the server checks it
  against the same file version, and the editor selects that passage and shows the usual preview.
- First version: one contiguous passage per proposal. Several edits in one reply come later, because
  they need new preview controls in the Wordcraft bridge.
- Ask a clarifying question only when the target is really unclear.

### Step 4 — Provider layer

- One interface in `ai-core`: messages, optional JSON schema, streaming, cancellation, usage counts and
  a common error type. Adapters translate; they contain no document logic.
- A provider registry lists each provider's capabilities (structured output, streaming, context size)
  and how to list its models, replacing the hard-coded model list.
- Validate every structured reply with Zod and allow one repair attempt, because providers differ in
  how strictly they follow a schema.
- New `ai_credentials` table: owner (user or project), provider, encrypted key, optional base URL. A
  forward migration copies existing Gemini keys. Old columns stay for one release.
- Settings store the chosen provider and model per project. Keys stay per account by default.
- Custom base URLs only for project owners, with private network addresses blocked unless the server
  explicitly allows them (needed for local Ollama). `local_only` keeps blocking external providers.

Adding a provider then means one adapter, one registry entry, and passing the shared contract tests.
An OpenAI-compatible adapter covers OpenRouter, Ollama and similar services.

### Step 5 — Efficiency and limits

- Stream answers into the panel and pass Stop through to the provider. Edits are previewed only when
  complete. Streaming is listed as deferred in `REMAINING_WORK.md`, so approving this step brings it
  into scope.
- Retry 429 and 503 with backoff; never retry a rejected key. Limit concurrent requests per user.
- Store token usage, duration and error type per turn. Never log prompts, document text or keys.
- Set reply and thinking limits per action. Thinking tokens may count against Gemini's output limit, so
  the fixed 8,192 limit could truncate long drafts; check this against the live API.
- Remove the old JSON-operation path in `ai.service.ts` and `ai-panel.tsx`. It rejects DOCX documents
  and auto-applies changes, which the approval rules do not allow. All 28 local documents are DOCX;
  confirm the same in production first.

## 4. Tests

- Extraction: synthetic DOCX fixtures for every case in step 1, plus malformed input.
- Real Wordcraft through Playwright: a multi-paragraph Write is accepted, saved, extracted and used by
  the next request. Current tests use one-line text, which is why these bugs passed.
- Context builder: ordering, budgets, trimming, discarded proposals, sources marked not for AI.
- Provider contract suite run against every adapter using recorded responses: structured reply,
  streaming, truncation, blocked, 401, 429, invalid JSON, cancellation.
- Authorization: roles, another user's key, another project's chat, stale file version.
- No live AI calls in the default suite. One opt-in script checks a real key with a synthetic document.

## 5. Risks

- Chat history and document text go to whichever provider is selected. The settings text must name it.
- Chats were visible to everyone who could view the project; since step 2 they are private to their
  author.
- Re-analysing existing documents adds one background job per document after deployment.
- The paragraph change alters the Wordcraft overlay, so its full test suite must pass again.

## 6. Order

1 -> 2 -> 3 -> 4 -> 5. Provider work comes after the document flow is correct, because a second provider
would hit the same empty-document bug. If another key is needed sooner, step 4 can move ahead of step 3.
