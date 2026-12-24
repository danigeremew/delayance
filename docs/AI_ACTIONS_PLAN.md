# AI actions: findings and draft plan

Status: steps 2-4 implemented on 2026-12-24. Step 1 is ready as `scripts/check-ai-commands.mjs`, but no
real AI has been asked yet, so how well a model chooses commands is still unknown. The command list is
in [AI_COMMANDS.md](AI_COMMANDS.md).

Differences from the plan below: Gemini and OpenAI replies are checked by us and repaired once, but
not forced into the format. Comments and equations can only be reached by selecting them. The AI is
not told where the cursor is.

Goal: "justify all pages", "remove everything" or "make the title a heading" is understood as an
operation on the document, not as a request to rewrite text. The AI should also know the rest of the
document and the other documents in the project.

## 1. Short answer

- **It is possible with what we have.** Every action in Wordcraft is already a named command that
  takes JSON. "Justify" is `para.align {"value": "justify"}`.
- **An action is just text in an agreed format.** The model does not touch the document. It writes a
  small JSON list saying what to do; we check it and the editor does it. Text-only models can do this.
- **Free Gemini can do it.** No other kind of AI is needed. Its real limits are the number of requests
  and privacy, not ability (section 4).
- **What is missing is ours:** the reply format only allows text, and the AI is not told about
  formatting or the other documents.

## 2. What happens today

| Question                                     | Today                                                       |
| -------------------------------------------- | ----------------------------------------------------------- |
| Does the AI see the whole document?          | Yes, as numbered paragraphs, up to about 200,000 characters |
| Does it know the formatting?                 | Only which paragraphs are headings or tables                |
| Does it know other documents in the project? | No. Only project memory and the start of each source        |
| What can it do?                              | Answer, review, insert text, replace text                   |
| Can it delete?                               | No. An empty replacement is rejected                        |

## 3. What Wordcraft offers

Its README says it was "designed to be driven by people _and_ by AI agents". In the revision we use:

- 638 commands, about 400 of which change the document. Menus, shortcuts and its AI tools all use them.
- `inspect` describes a document as JSON: each paragraph with its style, alignment, list and bold text.
- Several commands can be merged into **one undo step** (`merge_undo_since`).
- It ships an MCP server, the standard way for AI apps to use tools. That is for its desktop and
  command-line versions. We do not need it: our browser editor contains the same command engine.

**Tested on a real DOCX** with Wordcraft's command-line tool, built from our pinned revision and given
JSON like an AI would return: justify everything, replace a word everywhere, two headings, one bold
word and narrow margins, in one run of about 20 ms. "Delete everything" also worked. This tested the
commands only. No AI model and not our browser editor.

Before this work the AI could use none of them.

## 4. Models and free APIs

| Question                   | Finding                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| Can Gemini return actions? | Yes. It can be forced to follow a JSON format, including a list of different action types |
| Is that free?              | Yes for Helium, Hydrogen, 3.8 Flash and 3.5 Flash-Lite. Not for 3.1 Pro or Carbon         |
| Free limits                | Per minute and per day, different per model, shown only in your AI Studio account         |
| Privacy on the free tier   | **Google uses free-tier content to improve its products.** Paid-tier content is not used  |
| OpenAI, Claude             | Can do it too                                                                             |
| Small local models         | Can try, but make more mistakes. Our checks catch invalid actions, not wrong choices      |

So the model is not the limitation, but better models choose the right action more often. Because free
requests are limited, the design should need **one AI call per request**.

Google advises offering a model at most 10-20 separate tools. We would send one format plus a
reference list of commands instead, so that limit does not apply directly, but a long list may still
lead to more wrong choices. Section 6 tests this.

## 5. Recommended design

**Changed after discussion:** the AI uses Wordcraft's own commands. The first draft proposed a short
list of our own, which would have limited the AI to whatever we had added.

One AI call returns an answer and a list of commands, each with the part of the document it acts on:

```json
{
  "answer": "Justified the document and made the title a heading.",
  "actions": [
    { "where": "document", "command": "para.align", "params": { "value": "justify" } },
    {
      "where": { "from": 1, "to": 1 },
      "command": "para.style",
      "params": { "style": "Heading1" }
    }
  ]
}
```

1. The AI gets the command list, which Wordcraft generates itself with names and parameters.
2. The API checks the user's role and that each command is allowed.
3. The editor selects the target, then runs the commands on a **preview copy**. Wordcraft checks the
   parameters. If one is wrong, its error goes back to the AI for one correction.
4. The panel lists what will change in plain words. ✓ applies it as one undo step, ✕ drops it.

This keeps the approval rules and works with every provider.

### Which commands

The AI gets **255** of the 638, listed in [AI_COMMANDS.md](AI_COMMANDS.md). All 255 were run on a real
document. They cover text, formatting, lists, styles, tables, layout, headers, references, comments,
tracked changes, pictures, charts, equations and form fields.

The earlier estimate was 350. The difference is mostly second names for the same action, mouse drags
and clipboard steps, so little is lost and the AI has fewer near-identical choices. 29 are blocked for
safety. Sending the list adds roughly 8,000 tokens to a request, at the start where providers can
reuse it from cache.

### Where an action applies

| Where                      | Example                    |
| -------------------------- | -------------------------- |
| Whole document             | "justify everything"       |
| Selection or cursor        | "make this bold"           |
| Paragraphs, by number      | "make the title a heading" |
| Words inside a paragraph   | "underline the deadline"   |
| Table, row, column or cell | "add a row to this table"  |
| Picture, shape or chart    | "centre the logo"          |

### What this approach costs us

- **Commands act on the current selection.** The AI must always say where, and we select it first.
  In a test, adding a table of contents while everything was selected replaced the whole document.
- **Some mistakes are silent.** Wordcraft refuses an unknown command or a wrong value, but ignores an
  unknown formatting name. We must compare before and after, and say so when nothing changed.
- **The format can only be partly enforced.** Providers may reject a strict format covering 255 commands,
  so Wordcraft's own checks do that part.

### What the AI is told

- **Formatting:** a short tag only where a paragraph differs from normal, such as
  `[1 heading1 center]`. Cheap, and enough for "make the other headings match".
- **Other documents:** titles and headings of the project's other documents, plus the passages that
  best match the request, within a size limit. Read only: actions change the open document only.

### Left out on purpose

- A list of actions of our own. It would only ever do what we had added.
- A multi-step agent that acts, looks and continues. It costs several calls per request and is listed as
  deferred. The same commands can be reused if we want it later.
- Showing the AI pictures of pages. Not needed for these actions.

## 6. Implementation steps

Each step is a separate change that can be reviewed and tried.

1. **Test whether free Gemini chooses well.** A script you run with your own key: about 30 requests on a
   made-up document, with the full list and with a shorter one. No app changes.
   _Done when_ we know which list to send. If the full list does poorly, common commands get full details
   and the rest a short line.
2. **Actions on whole paragraphs, from request to saved file.** The reply gains `actions`; the API checks
   the command, its settings and the user's role; the editor previews and applies them as one undo step;
   the panel lists the changes. Works on the whole document, the selection and numbered paragraphs.
   _Done when_ "justify all pages", "remove everything" and "make the title a heading" preview, apply,
   save and undo in the real editor.
3. **Tables, objects and words inside a paragraph.**
   _Done when_ "add a row to the second table" and "underline the deadline" work.
4. **Better context.** Formatting tags for the open document, style names, and the project's other
   documents.
   _Done when_ "make the other headings match" and "use the budget from the other document" work.

Problems to solve in step 2:

- We confirm a save by looking for the new text in the file. Formatting has no new text, so that check
  must change.
- Gemini and OpenAI are not yet forced to follow our reply format; only Claude is.
- A command that changes nothing must be reported, not shown as done.

## 7. Questions for us

1. ✓ / ✕ for everything together at first, or for each action?
2. Should harmless changes, such as alignment, apply immediately with Undo, or always preview? The
   project rules currently require a preview.
3. Is free-tier Gemini acceptable for real documents, given that Google may use the content?

## Sources

- Wordcraft at revision `8e986366`: `README.md`, `docs/mcp.md`, `crates/engine`
- [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output)
- [Gemini function calling](https://ai.google.dev/gemini-api/docs/function-calling)
- [Gemini pricing and free tier](https://ai.google.dev/gemini-api/docs/pricing)
- [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)
