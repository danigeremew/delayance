import { OFFICE_COMMANDS } from './office-commands';

/** Where an operation applies, in the numbering the model was shown. */
export type OperationPlace =
  | 'document'
  | 'selection'
  | { from: number; to: number; words?: string }
  | { table: number; row?: number; column?: number }
  | { object: number };

export interface OfficeOperation {
  command: string;
  params: Record<string, unknown>;
  where: OperationPlace;
  at?: 'before' | 'after';
}

/** Settings that make a command read a file. */
const FILE_SETTINGS = new Set(['path', 'import', 'original', 'data']);
/** `data` is also a chart's numbers, which are safe. */
const CHART_DATA = new Set(['insert.chart', 'chart.editData']);

/** Why an operation may not run, or null. Wordcraft checks the settings themselves. */
export function operationProblem({ command, params }: OfficeOperation): string | null {
  if (!Object.hasOwn(OFFICE_COMMANDS, command)) return `there is no command "${command}"`;
  for (const key of Object.keys(params))
    if (FILE_SETTINGS.has(key) && !(key === 'data' && CHART_DATA.has(command)))
      return `the setting "${key}" is not allowed`;
  if (command === 'insert.link' && 'url' in params) {
    const { url } = params;
    if (typeof url !== 'string' || !/^(https?:\/\/|mailto:)/i.test(url))
      return 'links must start with https://, http:// or mailto:';
  }
  if (command === 'text.insert' && !(typeof params.text === 'string' && params.text.trim()))
    return '"text" is empty';
  return null;
}

function brief(value: unknown): string {
  if (typeof value === 'string') return value.length > 60 ? `${value.slice(0, 57)}…` : value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (Array.isArray(value)) return value.map(brief).filter(Boolean).slice(0, 4).join(', ');
  if (value && typeof value === 'object')
    return Object.entries(value)
      .slice(0, 5)
      .map(([key, item]) => `${key} ${brief(item)}`.trim())
      .join(', ');
  return '';
}

function placeName(where: OperationPlace): string {
  if (where === 'document') return 'whole document';
  if (where === 'selection') return 'selection';
  if ('table' in where)
    return [
      `table ${where.table}`,
      where.row ? `row ${where.row}` : '',
      where.column ? `column ${where.column}` : '',
    ]
      .filter(Boolean)
      .join(', ');
  if ('object' in where) return `picture or shape ${where.object}`;
  if (where.words) return `“${brief(where.words)}”`;
  return where.to > where.from ? `paragraphs ${where.from}–${where.to}` : `paragraph ${where.from}`;
}

/** One line a person can read before accepting. */
export function describeOperation(operation: OfficeOperation): string {
  const label = OFFICE_COMMANDS[operation.command]?.[0] ?? operation.command;
  const entries = Object.entries(operation.params);
  const settings =
    operation.command === 'edit.replaceAll'
      ? `“${brief(operation.params.text)}” with “${brief(operation.params.with)}”`
      : entries.length === 1
        ? entries[0]![1] === true
          ? ''
          : brief(entries[0]![1])
        : brief(operation.params);
  const place = `${operation.at ? `${operation.at} ` : ''}${placeName(operation.where)}`;
  return `${label}${settings ? `: ${settings}` : ''} (${place})`;
}

const PROPS = `CharProps: font, size, bold, italic, strike, doubleStrike, caps, smallCaps, hidden (bool); underline "none|single|double|dotted|dash|wave"; color, shading "RRGGBB"; highlight (color name); vertAlign "baseline|superscript|subscript"; spacing, position (points).
ParaProps: align "left|center|right|justify"; indentLeft, indentRight, indentFirst, spaceBefore, spaceAfter (points); lineSpacing {"rule": "multiple|atLeast|exactly", "value": n}; keepNext, keepLines, pageBreakBefore, widowControl, contextualSpacing (bool); shading "RRGGBB".`;

/** The reference sent with a request that may change the document. It never varies, so it caches. */
export const OPERATIONS_GUIDE = `Operations change the document with Wordcraft commands. Each is {"command": "...", "params": {...}, "where": ...}, run in order.
where is one of:
- "document": everything
- "selection": what the user selected, or their cursor
- {"from": 2, "to": 4}: paragraphs by number; add "words": "exact text" for words inside them
- {"table": 1}: a table by number; add "row" and/or "column" (from 1) for part of it
- {"object": 1}: a picture, shape or chart by number
Commands that insert something never replace text: they go after the place, or before it with "at": "before". text.insert without "at" replaces the place; with "at" it adds new paragraphs, one per line.
All numbers refer to the document as given, even after earlier operations moved things.
Rules: use the fewest operations that do what was asked. Use "document" for the whole document instead of listing paragraphs. To delete content use text.delete, and table.deleteRow, table.deleteColumn or table.deleteTable for tables. Always state on or off, as in {"value": true}. Use only commands and settings listed here, spelled exactly. Use style names listed with the document. pt means points; colors are "RRGGBB".
${PROPS}
Commands (command, name, params; ? marks optional settings):
${Object.entries(OFFICE_COMMANDS)
  .map(([id, [label, params]]) => `${id} ${label}${params ? ` ${params}` : ''}`)
  .join('\n')}`;
