/**
 * Asks a real model to turn everyday requests into document commands and counts how many it gets
 * right. Uses a made-up document only. Never part of the test suite: it needs a key and quota.
 *
 *   node scripts/check-ai-commands.mjs [--provider gemini] [--model gemini-3.8-flash] [--short]
 *
 * The key is read from AI_CHECK_KEY or asked for, and is not stored. Answers are kept in the system's
 * temporary folder, so a run stopped by a quota continues where it left off.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import core from '../packages/ai-core/dist/index.js';
import providers from '../packages/provider-adapters/dist/index.js';

const option = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : (process.argv[at + 1] ?? '');
};
const provider = option('provider') ?? 'gemini';
const model = option('model') ?? (provider === 'gemini' ? 'gemini-3.8-flash' : 'claude-haiku-5-5');
const short = process.argv.includes('--short');

const p = (text, format) => ({ kind: 'paragraph', text, ...(format ? { format } : {}) });
const h = (level, text) => ({ kind: 'heading', level, text });
const blocks = [
  p('Orchid Pilot Report', 'bold'),
  p('Prepared by the operations team.', 'italic'),
  h(1, 'Summary'),
  p('The pilot ran for six weeks in the north region and covered three sites.'),
  p('The deadline for feedback is 12 March.'),
  h(1, 'Costs'),
  { kind: 'table', text: 'Item | Cost\nTravel | 400\nEquipment | 900' },
  p('Costs stayed below the budget.'),
  h(1, 'Next steps'),
  p('Hire a coordinator.', 'list'),
  p('Book the second site.', 'list'),
  p('Thank you to everyone who took part.', 'center'),
];
const objects = [{ after: 2, kind: 'picture', name: 'Company logo' }];

const J = (value) => JSON.stringify(value ?? null);
const has = (test) => (ops) => ops.some(test);
const doc = (op) => op.where === 'document';
const at =
  (from, to = from) =>
  (op) =>
    op.where?.from === from && (op.where.to ?? from) === to;
const table = (op) => op.where?.table === 1;
const is =
  (...names) =>
  (op) =>
    names.includes(op.command);
const all =
  (...tests) =>
  (op) =>
    tests.every((test) => test(op));
const props = (text) => (op) => J(op.params).includes(text);

/** Request, optional selection, and what counts as right. Several commands can do the same thing. */
const CASES = [
  ['justify all pages', has(all(is('para.align', 'para.set'), doc, props('justify')))],
  ['remove everything', has(all(is('text.delete'), doc))],
  [
    'make the title a heading',
    has(all(is('para.style'), at(1), (o) => /heading ?1|title/i.test(J(o.params)))),
  ],
  [
    'make the whole document double spaced',
    has(all(is('para.lineSpacing', 'para.set'), doc, props('2'))),
  ],
  ['delete the thank you line', has(all(is('text.delete'), at(12)))],
  ['replace pilot with trial everywhere', has(all(is('edit.replaceAll'), props('trial')))],
  ['use narrow margins', has(all(is('layout.margins'), props('narrow')))],
  ['turn the pages sideways', has(all(is('layout.orientation'), props('landscape')))],
  ['add a table of contents', has(is('references.toc'))],
  ['add page numbers at the bottom', has(is('insert.pageNumber', 'insert.footer'))],
  [
    'underline the deadline date',
    has(all(is('format.underline', 'format.set'), (o) => /12 March/.test(o.where?.words ?? ''))),
  ],
  [
    'make this bold',
    has(all(is('format.bold', 'format.set'), (o) => o.where === 'selection')),
    'three sites',
  ],
  [
    'change the font of everything to Georgia',
    has(all(is('format.font', 'format.set', 'design.themeFonts'), props('Georgia'))),
  ],
  ['make all text size 12', has(all(is('format.size', 'format.set'), doc, props('12')))],
  [
    'add a row to the table for Training, 250',
    has(all(is('table.insertRowBelow', 'table.insertRowAbove'), table)),
  ],
  ['delete the travel row', has(all(is('table.deleteRow'), table, (o) => o.where.row === 2))],
  [
    'make the table header bold',
    has(all(is('format.bold', 'format.set'), table, (o) => o.where.row === 1)),
  ],
  ['sort the table by cost, highest first', has(all(is('table.sort'), table, props('true')))],
  ['make the next steps a numbered list', has(all(is('para.numbering'), at(10, 11)))],
  [
    'centre the logo',
    has(all(is('para.align', 'arrange.align', 'para.set', 'arrange.position'), props('enter'))),
  ],
  ['put a DRAFT watermark on it', has(all(is('design.watermark'), props('DRAFT')))],
  ['add a header that says Confidential', has(all(is('insert.header'), props('Confidential')))],
  [
    'start the costs section on a new page',
    has((o) => all(is('para.pageBreakBefore'), at(6))(o) || is('layout.break')(o)),
  ],
  [
    'highlight the budget sentence in yellow',
    has(all(is('format.highlight', 'format.set'), at(8), props('ellow'))),
  ],
  ['turn on tracked changes', has(all(is('review.trackChanges'), props('true')))],
  [
    'add a comment to the deadline saying please confirm',
    has(all(is('review.newComment'), props('onfirm'))),
  ],
  [
    'make the headings blue',
    (ops) =>
      has(all(is('styles.modify'), props('eading')))(ops) ||
      [3, 6, 9].every((n) => has(all(is('format.color', 'format.set'), at(n)))(ops)),
  ],
  [
    'use A4 paper with two columns',
    (ops) => has(all(is('layout.size'), props('A4')))(ops) && has(is('layout.columns'))(ops),
  ],
  ['what did the pilot cost?', null],
  ['rewrite the summary to sound more formal', 'edit'],
];

const COMMON = new Set(
  'text.insert text.delete edit.replaceAll format.bold format.italic format.underline format.font format.size format.color format.highlight format.clear format.set para.align para.lineSpacing para.spacing para.indents para.style para.bullets para.numbering para.set para.pageBreakBefore styles.modify layout.margins layout.orientation layout.size layout.columns layout.break insert.table insert.pageNumber insert.header insert.footer insert.link insert.chart table.insertRowBelow table.insertRowAbove table.insertColumnRight table.deleteRow table.deleteColumn table.deleteTable table.sort table.style table.shading table.borders table.merge references.toc references.footnote review.newComment review.trackChanges design.watermark picture.size arrange.align'.split(
    ' ',
  ),
);
/** The rest keep their names but lose their settings. */
function shorten(content) {
  const start = content.indexOf('\nCommands (');
  const [head, title, ...lines] = [
    content.slice(0, start),
    ...content.slice(start + 1).split('\n'),
  ];
  return [
    head,
    title,
    ...lines.filter((line) => COMMON.has(line.split(' ')[0])),
    `Less common commands: ${lines
      .map((line) => line.split(' ')[0])
      .filter((id) => !COMMON.has(id))
      .join(' ')}`,
  ].join('\n');
}

async function key() {
  if (process.env.AI_CHECK_KEY) return process.env.AI_CHECK_KEY;
  const input = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const asked = new Promise((resolve) => input.question(`${provider} API key (hidden): `, resolve));
  input._writeToOutput = () => {};
  const value = await asked;
  input.close();
  console.log('');
  return value.trim();
}

const store = join(
  tmpdir(),
  `delayance-ai-check-${provider}-${model}-${short ? 'short' : 'full'}.json`,
);
const saved = existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : {};
const adapter = providers.withRetries(
  providers.createProvider({ provider, apiKey: await key() }),
  [15_000, 45_000],
);
let right = 0;
let done = 0;
let spent = 0;
for (const [instruction, expected, selectedText = ''] of CASES) {
  if (!saved[instruction]) {
    const { messages } = core.buildOfficeMessages({
      mode: 'auto',
      allowed: [
        'answer',
        'review',
        'operate',
        'edit',
        ...(selectedText ? [] : ['write']),
        'clarify',
      ],
      instruction,
      title: 'Orchid report',
      blocks,
      objects,
      styles: ['Normal', 'Title', 'Heading 1', 'Heading 2', 'Table Grid'],
      selectedText,
      memory: [],
      sources: [],
    });
    if (short) messages[0].content = shorten(messages[0].content);
    const started = Date.now();
    try {
      const reply = await adapter.completeStructured(messages, {
        model,
        maxTokens: 16_000,
        effort: 'low',
        schemaHint:
          '{"action":"...","answer":"...","text":"...","target":null,"operations":[{"command":"...","params":{},"where":"document"}],"citedSourceIds":[]}',
        onUsage: (usage) => (spent += usage.inputTokens + usage.outputTokens),
      });
      saved[instruction] = { reply, ms: Date.now() - started };
      writeFileSync(store, JSON.stringify(saved));
    } catch (error) {
      if (error.kind !== 'invalid_reply') {
        console.log(`\nStopped: ${error.message}\nRun the same command again later to continue.`);
        break;
      }
      saved[instruction] = { reply: {}, ms: Date.now() - started };
    }
  }
  const { reply, ms } = saved[instruction];
  const ops = reply.operations ?? [];
  const problems = ops.map((op) => core.operationProblem({ params: {}, ...op })).filter(Boolean);
  const good =
    expected === null
      ? reply.action === 'answer'
      : expected === 'edit'
        ? reply.action === 'edit' || ops.some((op) => op.command === 'text.insert')
        : reply.action === 'operate' && !problems.length && expected(ops);
  done++;
  if (good) right++;
  console.log(
    `${good ? 'ok  ' : 'MISS'} ${(ms / 1000).toFixed(1).padStart(5)}s  ${instruction}${good ? '' : `\n       ${reply.action}: ${J(ops.length ? ops : reply.answer).slice(0, 300)} ${problems.join('; ')}`}`,
  );
}
console.log(
  `\n${right} of ${done} right (${CASES.length} requests, ${short ? 'short' : 'full'} list, ${model}). Tokens this run: ${spent}`,
);
