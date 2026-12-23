import { describe, expect, it } from 'vitest';
import { buildOfficeMessages, OFFICE_BUDGETS, type OfficeBlock } from './office';

const build = (input: Partial<Parameters<typeof buildOfficeMessages>[0]> = {}) =>
  buildOfficeMessages({
    mode: 'ask',
    instruction: 'What is this?',
    title: 'Report',
    blocks: [{ kind: 'paragraph', text: 'Body text' }],
    selectedText: '',
    memory: [],
    sources: [],
    ...input,
  });

describe('buildOfficeMessages', () => {
  it('sends the document once, then history, then the request', () => {
    const { messages, partial } = build({
      history: [
        { instruction: 'Draft it', answer: 'Done', text: 'A draft', outcome: 'discarded' },
        { instruction: 'Why?', answer: 'Because' },
      ],
    });
    expect(partial).toBe(false);
    expect(messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
    ]);
    expect(messages.filter((message) => message.content.includes('Body text'))).toHaveLength(1);
    expect(JSON.parse(messages[3]!.content)).toMatchObject({ outcome: 'discarded' });
    expect(JSON.parse(messages.at(-1)!.content)).toMatchObject({ instruction: 'What is this?' });
  });

  it('shortens old turns to a list and always keeps the latest', () => {
    const big = 'x'.repeat(OFFICE_BUDGETS.history);
    const { messages } = build({
      history: [
        { instruction: 'First request', answer: 'ok', text: 'old', outcome: 'accepted' },
        { instruction: 'Second request', answer: big },
      ],
    });
    expect(messages).toHaveLength(5);
    expect(JSON.parse(messages[1]!.content).earlierRequests).toEqual(['First request (accepted)']);
    expect(messages[3]!.content).toContain(big);
  });

  it('keeps headings, the selection and matching sections of a long document', () => {
    const blocks: OfficeBlock[] = Array.from({ length: 200 }, (_, index) => [
      { kind: 'heading', level: 2, text: `Section ${index}` },
      { kind: 'paragraph', text: `${'filler '.repeat(400)}marker${index}end` },
    ]).flat();
    blocks[101] = { kind: 'paragraph', text: `${'filler '.repeat(400)}The chosen sentence` };
    blocks[301] = { kind: 'paragraph', text: `${'filler '.repeat(400)}quarterly revenue` };
    const { messages, partial } = build({
      blocks,
      instruction: 'Summarize quarterly revenue',
      selectedText: 'The chosen sentence',
    });
    const { document } = JSON.parse(messages[1]!.content);
    expect(partial).toBe(true);
    expect(document.length).toBeLessThan(OFFICE_BUDGETS.document + 1_000);
    for (const part of ['## Section 180', 'The chosen sentence', 'quarterly revenue', '[…]'])
      expect(document).toContain(part);
    expect(document).toContain('marker199end');
  });

  it('divides one huge paragraph and drops sources that do not fit', () => {
    const { messages } = build({
      blocks: [{ kind: 'paragraph', text: 'y'.repeat(OFFICE_BUDGETS.document * 2) }],
      sources: ['kept', 'z'.repeat(OFFICE_BUDGETS.sources)],
    });
    const context = JSON.parse(messages[1]!.content);
    expect(context.document).toContain('yyyy');
    expect(context.document.length).toBeLessThan(OFFICE_BUDGETS.document + 1_000);
    expect(context.sources).toEqual(['kept']);
  });
});
