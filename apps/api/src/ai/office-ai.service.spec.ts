import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectRole } from '@delayance/shared-types';
import type { DatabaseService } from '../database/database.service';
import type { DocumentsService } from '../documents/documents.service';
import type { OfficeService } from '../office/office.service';
import type { AiRequestLimiter } from './ai-request-limiter';
import type { AiService } from './ai.service';
import { ProviderError } from '@delayance/ai-core';
import { OfficeAiService } from './office-ai.service';

const hash = 'a'.repeat(64);
const extract = vi.hoisted(() => vi.fn());
vi.mock('@delayance/docx-engine', () => ({ extractDocumentAnalysis: extract }));

function setup() {
  const document = { title: 'Office document', fileHash: hash, currentVersion: 3 };
  const get = vi.fn().mockImplementation(async () => ({ ...document }));
  const completeStructured = vi
    .fn()
    .mockResolvedValue({ answer: 'Draft ready', text: 'New draft' });
  const values = vi.fn().mockImplementation((row) => ({
    returning: async () => [{ id: 'proposal', status: 'pending', ...row }],
  }));
  const insert = vi.fn().mockReturnValue({ values });
  const update = vi.fn().mockReturnValue({
    set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
  });
  const db = {
    insert,
    update,
    select: vi
      .fn()
      .mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) }) }),
  };
  const revision = {
    type: 'office-text',
    action: 'insert',
    text: 'New draft',
    originalText: '',
    fileHash: hash,
    version: 3,
  };
  const proposal = { documentId: 'document', status: 'pending', ops: [revision] };
  const ai = {
    resolveProvider: vi
      .fn()
      .mockResolvedValue({ adapter: { completeStructured }, model: 'gemini-3.8-flash' }),
    listChats: vi.fn().mockResolvedValue([{ id: 'chat', title: 'New chat' }]),
    listProposals: vi.fn().mockResolvedValue([]),
    touchChat: vi.fn().mockResolvedValue(undefined),
    createChat: vi.fn().mockResolvedValue({ id: 'chat' }),
    getProposal: vi.fn().mockResolvedValue(proposal),
    recordRequest: vi.fn().mockResolvedValue(undefined),
  };
  const limiter = { run: (_: string, work: () => unknown) => work() };
  const sessionForToken = vi
    .fn()
    .mockResolvedValue({ projectId: 'project', userId: 'user', permission: 'write' });
  const office = {
    download: vi.fn().mockImplementation(async () => ({
      file: Buffer.from('fixture'),
      fileHash: document.fileHash,
      version: document.currentVersion,
      title: document.title,
    })),
    sessionForToken,
  };
  const service = new OfficeAiService(
    { db } as unknown as DatabaseService,
    { get } as unknown as DocumentsService,
    office as unknown as OfficeService,
    ai as unknown as AiService,
    limiter as unknown as AiRequestLimiter,
  );
  const run = (
    mode: 'ask' | 'edit' | 'write' | 'review' | 'auto',
    role: ProjectRole = 'owner',
    selectedText = '',
  ) =>
    service.run('project', 'document', 'user', role, {
      mode,
      selectedText,
      instruction: 'Test instruction',
    });
  return {
    service,
    run,
    document,
    get,
    completeStructured,
    insert,
    values,
    update,
    revision,
    proposal,
    ai,
    sessionForToken,
  };
}

const analysis = (text: string, fileHash = hash) => ({
  fileHash,
  plainText: text,
  nodes: [{ kind: 'paragraph', text }],
});

beforeEach(() => extract.mockResolvedValue(analysis('Text from saved Wordcraft DOCX')));

describe('Wordcraft AI', () => {
  it('uses saved DOCX text and keeps Write pending without mutating document records', async () => {
    const fixture = setup();
    const result = await fixture.run('write');
    expect(result.externalProviderWarning).toBeNull();
    expect(fixture.completeStructured.mock.calls[0]?.[0][1].content).toContain(
      'Text from saved Wordcraft DOCX',
    );
    expect(result).toMatchObject({
      applied: false,
      proposal: {
        status: 'pending',
        ops: [{ type: 'office-text', action: 'insert', text: 'New draft' }],
      },
    });
    expect(fixture.update).not.toHaveBeenCalled();
  });

  it('takes the file and version from one snapshot, after the provider is resolved', async () => {
    const fixture = setup();
    fixture.ai.resolveProvider.mockImplementation(async () => {
      fixture.document.currentVersion = 4;
      fixture.document.fileHash = 'b'.repeat(64);
      extract.mockResolvedValue(analysis('Latest saved text', fixture.document.fileHash));
      return {
        adapter: { completeStructured: fixture.completeStructured },
        model: 'gemini-3.8-flash',
      };
    });
    const result = await fixture.run('write');
    expect(result.proposal).toMatchObject({ ops: [{ version: 4, fileHash: 'b'.repeat(64) }] });
    expect(fixture.completeStructured.mock.calls[0]?.[0][1].content).toContain('Latest saved text');
  });

  it('replaces the selection when there is one', async () => {
    const fixture = setup();
    expect((await fixture.run('edit', 'owner', 'Original selection')).proposal).toMatchObject({
      mode: 'edit',
      ops: [{ action: 'replace', originalText: 'Original selection' }],
    });
  });

  const document = (...rows: [string, string][]) => ({
    fileHash: hash,
    plainText: rows.map(([, text]) => text).join('\n'),
    nodes: rows.map(([kind, text]) => ({ kind, text })),
  });
  const report = document(
    ['heading', 'Summary'],
    ['paragraph', 'Repeated line'],
    ['paragraph', 'Second line'],
    ['table', 'a | b'],
    ['paragraph', 'Repeated line'],
    ['paragraph', 'Second line'],
  );

  it('edits the paragraphs the model names when nothing is selected', async () => {
    const fixture = setup();
    extract.mockResolvedValue(report);
    fixture.completeStructured.mockResolvedValue({
      action: 'edit',
      target: { from: 5, to: 6 },
      text: 'Shorter line',
    });
    expect(await fixture.run('auto')).toMatchObject({
      resolvedMode: 'edit',
      proposal: {
        mode: 'edit',
        ops: [
          {
            action: 'replace',
            originalText: 'Repeated line\nSecond line',
            passage: { paragraphs: ['Repeated line', 'Second line'], occurrence: 2 },
          },
        ],
      },
    });
    expect(fixture.completeStructured).toHaveBeenCalledOnce();
  });

  it.each([
    ['nothing', undefined],
    ['a table', { from: 3, to: 5 }],
    ['a heading with its body', { from: 1, to: 2 }],
    ['paragraphs that do not exist', { from: 6, to: 9 }],
    ['a backwards range', { from: 3, to: 2 }],
  ])('refuses an edit that names %s', async (_, target) => {
    const fixture = setup();
    extract.mockResolvedValue(report);
    fixture.completeStructured.mockResolvedValue({ action: 'edit', target, text: 'New' });
    await expect(fixture.run('edit')).rejects.toThrow('could not pin down');
    expect(fixture.insert).not.toHaveBeenCalled();
  });

  it('shows the model’s question instead of guessing', async () => {
    const fixture = setup();
    fixture.completeStructured.mockResolvedValue({ action: 'clarify', answer: 'Which part?' });
    expect(await fixture.run('auto')).toMatchObject({
      resolvedMode: 'ask',
      proposal: { mode: 'ask', answer: 'Which part?', ops: [] },
    });
  });

  it.each(['ask', 'review'] as const)('%s cannot apply provider-supplied text', async (mode) => {
    expect((await setup().run(mode)).proposal).toMatchObject({ ops: [] });
  });

  it('checks the role against the action the model returns', async () => {
    const fixture = setup();
    fixture.completeStructured.mockResolvedValue({ action: 'write', text: 'New' });
    await expect(fixture.run('auto', 'viewer')).rejects.toThrow('role does not allow');
    fixture.completeStructured.mockResolvedValue({ action: 'review', answer: 'Findings' });
    await expect(fixture.run('auto', 'viewer')).rejects.toThrow('role does not allow');
    expect(fixture.insert).not.toHaveBeenCalled();
    await expect(fixture.run('write', 'viewer')).rejects.toThrow('Contributor');
    // An explicit Ask stays an answer even if the model tries to write.
    fixture.completeStructured.mockResolvedValue({ action: 'write', text: 'New' });
    expect((await fixture.run('ask', 'viewer')).proposal).toMatchObject({ mode: 'ask', ops: [] });
  });

  it('needs an action in Auto and will not write over a selection', async () => {
    const fixture = setup();
    await expect(fixture.run('auto')).rejects.toThrow('did not say what to do');
    fixture.completeStructured.mockResolvedValue({ action: 'write', text: 'New' });
    await expect(fixture.run('auto', 'owner', 'Selected')).rejects.toThrow('without selecting');
  });

  it('rejects malformed provider output and surfaces safe provider errors', async () => {
    const fixture = setup();
    fixture.completeStructured.mockResolvedValue({ answer: 12, text: {} });
    await expect(fixture.run('write')).rejects.toThrow('invalid text proposal');
    expect(fixture.completeStructured).toHaveBeenCalledTimes(2);
    fixture.completeStructured
      .mockRejectedValueOnce(new ProviderError('invalid_reply', 'not JSON'))
      .mockResolvedValueOnce({ text: 'Repaired' });
    expect((await fixture.run('write')).proposal).toMatchObject({ ops: [{ text: 'Repaired' }] });
    fixture.insert.mockClear();
    fixture.completeStructured.mockRejectedValue(
      new Error('Gemini request failed (404). Choose another model.'),
    );
    await expect(fixture.run('write')).rejects.toThrow('Choose another model');
    expect(fixture.insert).not.toHaveBeenCalled();
  });

  it('rejects inconsistent snapshots and chats from other documents', async () => {
    const fixture = setup();
    extract.mockResolvedValue(analysis('Changed', 'b'.repeat(64)));
    await expect(fixture.run('write')).rejects.toThrow('document changed');
    fixture.ai.listChats.mockResolvedValue([]);
    await expect(
      fixture.service.run('project', 'document', 'user', 'owner', {
        mode: 'ask',
        selectedText: '',
        instruction: 'Question',
        chatId: 'other-chat',
      }),
    ).rejects.toThrow('Chat not found');
  });

  it('keeps one line per paragraph and confirms multi-paragraph text once saved', async () => {
    const fixture = setup();
    fixture.completeStructured.mockResolvedValue({
      answer: 'Draft',
      text: '\r\nFirst part\r\n\r\nSecond\u2011part\n',
    });
    expect((await fixture.run('write')).proposal).toMatchObject({
      ops: [{ text: 'First part\nSecond\u2011part' }],
    });
    fixture.revision.text = 'First part\nSecond\u2011part';
    fixture.document.currentVersion = 4;
    fixture.document.fileHash = 'b'.repeat(64);
    extract.mockResolvedValue(
      analysis('Before First part\nSecond-part after', fixture.document.fileHash),
    );
    expect(
      await fixture.service.authorize('project', 'proposal', 'user', 'owner', 'token', true),
    ).toEqual({ ok: true });
  });

  it('sends earlier turns with their outcome', async () => {
    const fixture = setup();
    const row = (status: string, mode = 'write') => ({
      mode,
      status,
      promptSummary: 'Draft an introduction',
      answer: 'Drafted',
      ops: [fixture.revision],
    });
    fixture.ai.listProposals.mockResolvedValue([row('rejected'), row('pending', 'auto')]);
    await fixture.service.run('project', 'document', 'user', 'owner', {
      mode: 'write',
      selectedText: '',
      instruction: 'Make it shorter',
      chatId: 'chat',
    });
    expect(fixture.ai.listProposals).toHaveBeenCalledWith('project', 'document', 'user', 'chat');
    const messages = fixture.completeStructured.mock.calls[0]?.[0];
    expect(messages).toHaveLength(5);
    expect(JSON.parse(messages[2].content)).toEqual({ instruction: 'Draft an introduction' });
    expect(JSON.parse(messages[3].content)).toEqual({
      answer: 'Drafted',
      text: 'New draft',
      outcome: 'discarded',
    });
    expect(JSON.parse(messages[4].content)).toMatchObject({ instruction: 'Make it shorter' });
  });

  it('does not offer Write in Auto while text is selected', async () => {
    const fixture = setup();
    fixture.completeStructured.mockResolvedValue({ action: 'edit', answer: 'Added', text: 'Kept' });
    await fixture.run('auto', 'owner', 'Selected words');
    const request = JSON.parse(fixture.completeStructured.mock.calls[0]?.[0].at(-1).content);
    const offered = (request.actions as string[]).map((action) => action.split(':')[0]);
    expect(offered).toEqual(['answer', 'review', 'edit', 'clarify']);
  });

  it('requires the same user and a writable WOPI session before accepting', async () => {
    const fixture = setup();
    fixture.sessionForToken.mockResolvedValue({
      projectId: 'project',
      userId: 'other-user',
      permission: 'write',
    });
    await expect(
      fixture.service.authorize('project', 'proposal', 'user', 'owner', 'token'),
    ).rejects.toThrow('writable editor session');
    fixture.sessionForToken.mockResolvedValue({
      projectId: 'project',
      userId: 'user',
      permission: 'read',
    });
    await expect(
      fixture.service.authorize('project', 'proposal', 'user', 'owner', 'token'),
    ).rejects.toThrow('writable editor session');
    expect(fixture.update).not.toHaveBeenCalled();
  });

  it('rejects stale proposals and marks accepted only after saved text is verified', async () => {
    const fixture = setup();
    expect(
      await fixture.service.authorize('project', 'proposal', 'user', 'owner', 'token'),
    ).toEqual(fixture.revision);
    await expect(
      fixture.service.authorize('project', 'proposal', 'user', 'owner', 'token', true),
    ).rejects.toThrow('not saved');
    fixture.document.currentVersion = 4;
    fixture.document.fileHash = 'b'.repeat(64);
    await expect(
      fixture.service.authorize('project', 'proposal', 'user', 'owner', 'token'),
    ).rejects.toThrow('Document changed');
    extract.mockResolvedValue(analysis('Unrelated change', fixture.document.fileHash));
    await expect(
      fixture.service.authorize('project', 'proposal', 'user', 'owner', 'token', true),
    ).rejects.toThrow('does not contain');
    extract.mockResolvedValue(analysis('New draft', fixture.document.fileHash));
    expect(
      await fixture.service.authorize('project', 'proposal', 'user', 'owner', 'token', true),
    ).toEqual({ ok: true });
    expect(fixture.update).toHaveBeenCalledOnce();
  });

  const request = { mode: 'ask' as const, selectedText: '', instruction: 'Private question' };

  it('passes the answer on as it arrives, without the rest of the reply', async () => {
    const fixture = setup();
    fixture.completeStructured.mockImplementation(async (_, options) => {
      options.onText('{"action":"answer","answer":"Line');
      options.onText(' one\\');
      options.onText('nLine two","text":"hidden"}');
      options.onUsage({ inputTokens: 10, outputTokens: 4 });
      return { answer: 'Line one\nLine two' };
    });
    const events: unknown[] = [];
    await fixture.service.run('project', 'document', 'user', 'owner', request, {
      onEvent: (event) => events.push(event),
    });
    expect(events.map((event) => (event as { text: string }).text).join('')).toBe(
      'Line one\nLine two',
    );
    expect(fixture.ai.recordRequest).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 10, outputTokens: 4, errorKind: null }),
    );
    expect(JSON.stringify(fixture.ai.recordRequest.mock.calls)).not.toContain('Private question');
  });

  it('records why a request failed', async () => {
    const fixture = setup();
    fixture.completeStructured.mockRejectedValue(new ProviderError('quota', 'Quota reached'));
    await expect(fixture.run('ask')).rejects.toThrow('Quota reached');
    expect(fixture.ai.recordRequest).toHaveBeenCalledWith(
      expect.objectContaining({ errorKind: 'quota' }),
    );
  });

  it('stores nothing from a stopped request', async () => {
    const fixture = setup();
    const stop = new AbortController();
    fixture.completeStructured.mockImplementation(async (_, options) => {
      stop.abort();
      expect(options.signal.aborted).toBe(true);
      return { answer: 'Too late' };
    });
    await expect(
      fixture.service.run('project', 'document', 'user', 'owner', request, {
        signal: stop.signal,
      }),
    ).rejects.toThrow(/abort/i);
    expect(fixture.insert).not.toHaveBeenCalled();
    expect(fixture.ai.recordRequest).toHaveBeenCalledWith(
      expect.objectContaining({ errorKind: 'cancelled' }),
    );
  });
});
