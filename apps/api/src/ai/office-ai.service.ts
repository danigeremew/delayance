import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { and, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import {
  buildOfficeMessages,
  describeOperation,
  operationProblem,
  ProviderError,
  type LlmMessage,
  type OfficeAction,
  type OfficeOperation,
  type OfficeTurn,
} from '@delayance/ai-core';
import type { DocumentAnalysis } from '@delayance/document-model';
import { extractDocumentAnalysis } from '@delayance/docx-engine';
import {
  officeActionsRevisionSchema,
  officeAiRequestSchema,
  officeTextRevisionSchema,
  type OfficeActionsRevision,
} from '@delayance/validation';
import type { ProjectRole } from '@delayance/shared-types';
import { DatabaseService } from '../database/database.service';
import { aiProposals, documents, projectMemoryItems, projectSources } from '../database/schema';
import { DocumentsService } from '../documents/documents.service';
import { OfficeService } from '../office/office.service';
import { canEditContent, roleAtLeast } from '../rbac/roles';
import { AiRequestLimiter } from './ai-request-limiter';
import { AiService } from './ai.service';
import { answerStream } from './answer-stream';

const count = z.number().int().positive();

/** Some providers can only return settings as a JSON string. */
const paramsSchema = z.preprocess((value) => {
  if (typeof value !== 'string') return value ?? {};
  try {
    return value.trim() ? JSON.parse(value) : {};
  } catch {
    return value;
  }
}, z.record(z.unknown()));

const operationSchema = z.object({
  command: z.string().max(100),
  params: paramsSchema,
  where: z.preprocess(
    // Unused parts of a place may come back as null.
    (value) =>
      value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).filter(([, part]) => part !== null))
        : value,
    z.union([
      z.enum(['document', 'selection']),
      z
        .object({ from: count, to: count.optional(), words: z.string().max(5000).optional() })
        .strict()
        .transform(({ from, to, words }) => ({
          from,
          to: to ?? from,
          ...(words ? { words } : {}),
        })),
      z.object({ table: count, row: count.optional(), column: count.optional() }).strict(),
      z.object({ object: count }).strict(),
    ]),
  ),
  at: z
    .enum(['before', 'after'])
    .nullish()
    .transform((at) => at ?? undefined),
});

const replySchema = z.object({
  action: z.enum(['answer', 'operate', 'edit', 'write', 'review', 'clarify']).optional(),
  operations: z.array(operationSchema).max(50).nullish(),
  target: z
    .object({ from: z.number().int().positive(), to: z.number().int().positive() })
    .nullish(),
  answer: z.string().max(100000).default(''),
  text: z.string().max(100000).default(''),
  citedSourceIds: z.array(z.string().uuid()).max(100).default([]),
});

function operationsJsonSchema() {
  const optional = (type: string) => ({ anyOf: [{ type }, { type: 'null' }] });
  const place = (properties: Record<string, unknown>) => ({
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  });
  return {
    type: 'array',
    items: place({
      command: { type: 'string' },
      // Every command has its own settings, which a schema this size cannot hold.
      params: { type: 'string', description: 'The settings as a JSON object' },
      where: {
        anyOf: [
          { type: 'string', enum: ['document', 'selection'] },
          place({
            from: { type: 'integer' },
            to: { type: 'integer' },
            words: optional('string'),
          }),
          place({
            table: { type: 'integer' },
            row: optional('integer'),
            column: optional('integer'),
          }),
          place({ object: { type: 'integer' } }),
        ],
      },
      at: { anyOf: [{ type: 'string', enum: ['before', 'after'] }, { type: 'null' }] },
    }),
  };
}

/** The same shape as `replySchema`, for providers that can enforce one. */
function replyJsonSchema(allowed: OfficeAction[]) {
  const text = { type: 'string' };
  const paragraph = { type: 'integer' };
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'action',
      'answer',
      'text',
      'target',
      ...(allowed.includes('operate') ? ['operations'] : []),
      'citedSourceIds',
    ],
    properties: {
      ...(allowed.includes('operate') ? { operations: operationsJsonSchema() } : {}),
      action: { type: 'string', enum: allowed },
      answer: text,
      text,
      target: {
        anyOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['from', 'to'],
            properties: { from: paragraph, to: paragraph },
          },
          { type: 'null' },
        ],
      },
      citedSourceIds: { type: 'array', items: text },
    },
  };
}

/** Each line becomes a paragraph in the editor, so blank separator lines are dropped. */
function paragraphs(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\n(?:[ \t]*\n)+/g, '\n')
    .replace(/^\n+|\n+$/g, '');
}

/** Compares wording only: DOCX stores some hyphens as elements and re-flows whitespace. */
function comparable(text: string): string {
  return text
    .replace(/\u00ad/g, '')
    .replace(/\u2011/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Ignores what Wordcraft and the DOCX reader may write differently. */
const passageKey = (text: string) => text.replace(/[\s\u00ad\ufffc]/g, '').replace(/\u2011/g, '-');

/** The exact paragraphs an edit names, and which of their repeats in the document they are. */
function passageAt(nodes: DocumentAnalysis['nodes'], target: { from: number; to: number }) {
  const chosen = nodes.slice(target.from - 1, target.to);
  const isBody = chosen.every((node) => node.kind === 'paragraph');
  const isOneHeading = chosen.length === 1 && chosen[0]!.kind === 'heading';
  if (
    target.to < target.from ||
    target.to > nodes.length ||
    chosen.length > 200 ||
    !(isBody || isOneHeading)
  )
    return null;
  const wanted = chosen.map((node) => passageKey(node.text));
  let occurrence = 1;
  for (let start = 0; start < target.from - 1; start++) {
    if (
      wanted.every((key, offset) => {
        const node = nodes[start + offset];
        return node && node.kind !== 'table' && passageKey(node.text) === key;
      })
    )
      occurrence++;
  }
  return { paragraphs: chosen.map((node) => node.text), occurrence };
}

type EditorPlace = OfficeActionsRevision['items'][number]['where'];

/** Names a place so the editor can find it in its own copy, or says why it cannot be named. */
function editorPlace(
  { nodes, tableCount, objects = [] }: DocumentAnalysis,
  where: OfficeOperation['where'],
): EditorPlace | string {
  if (where === 'document' || where === 'selection') return { kind: where };
  if ('table' in where)
    return where.table > tableCount
      ? `there is no table ${where.table}`
      : {
          kind: 'table',
          index: where.table,
          of: tableCount,
          ...(where.row ? { row: where.row } : {}),
          ...(where.column ? { column: where.column } : {}),
        };
  if ('object' in where)
    return where.object > objects.length
      ? `there is no object ${where.object}`
      : { kind: 'object', index: where.object, of: objects.length };
  const paragraph = (number: number) => {
    const node = nodes[number - 1];
    if (!node || node.kind === 'table') return null;
    const key = passageKey(node.text);
    const occurrence =
      1 +
      nodes
        .slice(0, number - 1)
        .filter((item) => item.kind !== 'table' && passageKey(item.text) === key).length;
    return { text: node.text, occurrence };
  };
  const from = paragraph(where.from);
  const to = paragraph(where.to);
  if (!from || !to || where.to < where.from)
    return `there are no paragraphs ${where.from} to ${where.to}`;
  return { kind: 'paragraphs', from, to, ...(where.words ? { words: where.words } : {}) };
}

/** Checks operations against the allowed commands and the document they were written for. */
function editorActions(analysis: DocumentAnalysis, operations: OfficeOperation[]) {
  const problems: string[] = [];
  const items: OfficeActionsRevision['items'] = [];
  operations.forEach((operation, index) => {
    const place = editorPlace(analysis, operation.where);
    const problem = operationProblem(operation) ?? (typeof place === 'string' ? place : null);
    if (problem || typeof place === 'string') {
      problems.push(`Operation ${index + 1} (${operation.command}): ${problem}`);
      return;
    }
    const { command, params, at } = operation;
    items.push({
      command,
      params:
        command === 'text.insert' ? { ...params, text: paragraphs(String(params.text)) } : params,
      where: place,
      ...(at ? { at } : {}),
      label: describeOperation(operation).slice(0, 500),
    });
  });
  return { items, problems };
}

/** Stored replies of one chat as turns for the model, oldest first. */
function chatHistory(rows: Awaited<ReturnType<AiService['listProposals']>>): OfficeTurn[] {
  const outcomes = { pending: 'not applied', accepted: 'accepted', rejected: 'discarded' } as const;
  return rows
    .filter((row) => row.mode !== 'auto')
    .map((row) => {
      const revision = officeTextRevisionSchema.safeParse(row.ops[0]);
      const actions = officeActionsRevisionSchema.safeParse(row.ops[0]);
      if (actions.success)
        return {
          instruction: row.promptSummary,
          answer: row.answer ?? '',
          operations: actions.data.items.map((item) => item.label),
          outcome: outcomes[row.status],
        };
      return {
        instruction: row.promptSummary,
        answer: row.answer ?? '',
        ...(revision.success ? { text: revision.data.text, outcome: outcomes[row.status] } : {}),
      };
    });
}

/** A live view of the reply for the caller. `reset` discards what was shown before a repair. */
export type OfficeAiEvent = { type: 'delta'; text: string } | { type: 'reset' };

export interface OfficeAiRunOptions {
  signal?: AbortSignal;
  onEvent?: (event: OfficeAiEvent) => void;
}

/** Reply limits include the model's reasoning, so drafting gets the most room. */
const REPLY_TOKENS = { ask: 16_000, review: 16_000, write: 32_000, edit: 32_000, auto: 32_000 };

@Injectable()
export class OfficeAiService {
  private readonly logger = new Logger(OfficeAiService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly documents: DocumentsService,
    private readonly office: OfficeService,
    private readonly ai: AiService,
    private readonly limiter: AiRequestLimiter,
  ) {}

  run(
    projectId: string,
    documentId: string,
    userId: string,
    role: ProjectRole,
    request: z.infer<typeof officeAiRequestSchema>,
    options: OfficeAiRunOptions = {},
  ) {
    return this.limiter.run(userId, () =>
      this.turn(projectId, documentId, userId, role, request, options),
    );
  }

  private async turn(
    projectId: string,
    documentId: string,
    userId: string,
    role: ProjectRole,
    request: z.infer<typeof officeAiRequestSchema>,
    { signal, onEvent }: OfficeAiRunOptions,
  ) {
    await this.documents.get(projectId, documentId);
    const existing = request.chatId
      ? (await this.ai.listChats(projectId, documentId, userId)).find(
          (item) => item.id === request.chatId,
        )
      : null;
    if (existing === undefined) throw new BadRequestException('Chat not found for this document');
    const refused = request.correction
      ? await this.refusedActions(projectId, documentId, userId, request.correction.proposalId)
      : null;
    const history = existing
      ? chatHistory(
          (await this.ai.listProposals(projectId, documentId, userId, existing.id)).filter(
            (row) => !refused || row.id !== refused.id,
          ),
        )
      : [];
    // An explicit mode wins. In Auto the model's reply states the action.
    const mode = request.mode === 'auto' ? (request.preferredMode ?? 'auto') : request.mode;
    if (mode === 'review' && !roleAtLeast(role, 'reviewer'))
      throw new ForbiddenException('Reviewer role required');
    if ((mode === 'edit' || mode === 'write') && !canEditContent(role))
      throw new ForbiddenException('Contributor role required');
    const allowed: OfficeAction[] = {
      ask: ['answer' as const],
      review: ['review' as const],
      write: ['write' as const],
      edit: ['operate' as const, 'edit' as const, 'clarify' as const],
      auto: [
        'answer' as const,
        ...(roleAtLeast(role, 'reviewer') ? ['review' as const] : []),
        ...(canEditContent(role) ? ['operate' as const, 'edit' as const] : []),
        // Write inserts at a cursor, so a selection rules it out: additions go through Edit.
        ...(canEditContent(role) && !request.selectedText.trim() ? ['write' as const] : []),
        'clarify' as const,
      ],
    }[mode];
    const chat =
      existing ??
      (await this.ai.createChat({
        projectId,
        documentId,
        userId,
        title: request.instruction.slice(0, 60),
      }));
    if (existing) await this.ai.touchChat(existing, request.instruction);
    const { adapter, model, provider } = await this.ai.resolveProvider(projectId, userId);
    const snapshot = await this.office.download(projectId, documentId);
    const { file } = snapshot;
    const analysis = await extractDocumentAnalysis(file);
    if (analysis.fileHash !== snapshot.fileHash)
      throw new ConflictException('The document changed. Retry with the latest saved version.');
    const memories = await this.database.db
      .select()
      .from(projectMemoryItems)
      .where(eq(projectMemoryItems.projectId, projectId));
    const sources = await this.database.db
      .select()
      .from(projectSources)
      .where(
        and(
          eq(projectSources.projectId, projectId),
          eq(projectSources.aiMayUse, true),
          eq(projectSources.outdated, false),
        ),
      );
    const siblings = await this.database.db
      .select({ title: documents.title, analysis: documents.analysisContent })
      .from(documents)
      .where(and(eq(documents.projectId, projectId), ne(documents.id, documentId)))
      .orderBy(desc(documents.updatedAt))
      .limit(50);
    const prompt = buildOfficeMessages({
      mode,
      allowed,
      instruction: request.instruction,
      title: snapshot.title,
      blocks: analysis.nodes,
      selectedText: request.selectedText,
      memory: memories.map((item) => `[${item.kind}] ${item.body}`),
      sources: sources.map(
        (item) => `[${item.id}] ${item.title}: ${item.textContent.slice(0, 1200)}`,
      ),
      history,
      objects: analysis.objects,
      styles: analysis.styles,
      otherDocuments: siblings.flatMap((item) =>
        item.analysis?.nodes?.length ? [{ title: item.title, blocks: item.analysis.nodes }] : [],
      ),
    });
    if (refused)
      prompt.messages.push({
        role: 'user',
        content: JSON.stringify({
          previousOperations: refused.items.map(({ command, params, label }) => ({
            command,
            params,
            label,
          })),
          refusedBecause: request.correction!.errors,
          task: 'The editor refused those operations, so nothing was changed. Reply again with corrected operations for the same request.',
        }),
      });
    const usage = { inputTokens: 0, outputTokens: 0 };
    let reported = false;
    const ask = async (messages: LlmMessage[]) => {
      signal?.throwIfAborted();
      const sent = Date.now();
      let firstText: number | null = null;
      const forward = onEvent && answerStream((text) => onEvent({ type: 'delta', text }));
      const raw = await adapter.completeStructured(messages, {
        model,
        schemaHint: allowed.includes('operate')
          ? '{"action":"...","answer":"...","text":"...","target":null,"operations":[{"command":"...","params":{},"where":"document"}],"citedSourceIds":[]}'
          : '{"action":"...","answer":"...","text":"...","target":{"from":1,"to":1},"citedSourceIds":[]}',
        schema: replyJsonSchema(allowed),
        maxTokens: REPLY_TOKENS[mode],
        effort: request.effort,
        signal,
        onUsage: (spent) => {
          reported = true;
          usage.inputTokens += spent.inputTokens;
          usage.outputTokens += spent.outputTokens;
        },
        ...(forward
          ? {
              onText: (chunk: string) => {
                firstText ??= Date.now() - sent;
                forward(chunk);
              },
            }
          : {}),
      });
      // Timings only: never prompts or replies.
      this.logger.log(
        `${provider} ${model} (effort ${request.effort ?? 'default'}): first text after ${firstText ?? '-'} ms, done after ${Date.now() - sent} ms, ` +
          `${usage.inputTokens} in / ${usage.outputTokens} out tokens`,
      );
      return replySchema.safeParse(raw).data ?? null;
    };
    const askOrNull = (messages: LlmMessage[]) =>
      ask(messages).catch((error: unknown) => {
        if (error instanceof ProviderError && error.kind === 'invalid_reply') return null;
        throw error;
      });
    const started = Date.now();
    const record = (errorKind: string | null) =>
      this.ai.recordRequest({
        projectId,
        userId,
        provider,
        model,
        mode,
        ...(reported ? usage : {}),
        durationMs: Date.now() - started,
        errorKind,
      });
    const problemsOf = (value: z.infer<typeof replySchema> | null) => {
      if (!value) return ['Reply with JSON only, in the requested shape.'];
      if (value.action !== 'operate' || !allowed.includes('operate')) return [];
      if (!value.operations?.length) return ['operations is empty.'];
      return editorActions(analysis, value.operations).problems;
    };
    let reply: z.infer<typeof replySchema> | null;
    try {
      reply = await askOrNull(prompt.messages);
      const problems = problemsOf(reply);
      // Providers follow a schema with different strictness, so one repair is allowed.
      if (problems.length) {
        onEvent?.({ type: 'reset' });
        reply = await askOrNull([
          ...prompt.messages,
          {
            role: 'user',
            content: `Your previous reply was not valid. ${problems.slice(0, 10).join(' ').slice(0, 3000)} Reply again.`,
          },
        ]);
      }
      signal?.throwIfAborted();
    } catch (error) {
      if (signal?.aborted) {
        await record('cancelled');
        throw error;
      }
      await record(error instanceof ProviderError ? error.kind : 'unexpected');
      throw new BadRequestException(error instanceof Error ? error.message : 'AI request failed');
    }
    await record(reply ? null : 'invalid_reply');
    if (!reply)
      throw new BadRequestException('The AI returned an invalid text proposal. Retry the request.');
    // Only Auto and Edit leave the model a choice; other modes are what the user picked.
    const action =
      allowed.length === 1 ? allowed[0] : (reply.action ?? (mode === 'edit' ? 'edit' : undefined));
    if (!action) throw new BadRequestException('The AI did not say what to do. Retry the request.');
    const selected = request.selectedText.trim() ? request.selectedText : '';
    if (action === 'write' && selected && canEditContent(role))
      throw new BadRequestException(
        'Place the cursor without selecting text to add new content, then retry.',
      );
    if (!allowed.includes(action))
      throw new ForbiddenException('Your role does not allow that change to this document.');
    const remaining = action === 'operate' ? problemsOf(reply) : [];
    if (remaining.length)
      throw new BadRequestException(
        'The AI could not turn that into document changes. Try saying it another way.',
      );
    const resolved =
      action === 'answer' || action === 'clarify' ? 'ask' : action === 'operate' ? 'edit' : action;
    const editing = action === 'write' || action === 'edit';
    if (editing && !reply.text.trim())
      throw new BadRequestException('The AI returned no proposed text. Retry the request.');
    const passage =
      action === 'edit' && !selected && reply.target
        ? passageAt(analysis.nodes, reply.target)
        : null;
    const originalText = action === 'edit' ? selected || passage?.paragraphs.join('\n') : '';
    if (originalText === undefined || originalText.length > 50000)
      throw new BadRequestException(
        'The AI could not pin down the passage to change. Select it in the document and retry.',
      );
    const base = { fileHash: analysis.fileHash, version: snapshot.version };
    const revision =
      action === 'operate'
        ? officeActionsRevisionSchema.parse({
            type: 'office-actions',
            items: editorActions(analysis, reply.operations ?? []).items,
            ...base,
          })
        : editing
          ? officeTextRevisionSchema.parse({
              type: 'office-text',
              action: action === 'edit' ? 'replace' : 'insert',
              originalText,
              ...(passage ? { passage } : {}),
              text: paragraphs(reply.text),
              ...base,
            })
          : null;
    const allowedSources = new Set(sources.map((item) => item.id));
    const values = {
      mode: resolved,
      model,
      provider,
      answer: reply.answer,
      ops: revision ? [revision] : [],
      citedSourceIds: reply.citedSourceIds.filter((id) => allowedSources.has(id)),
    };
    // A correction takes the place of what the editor refused, so the chat shows one turn.
    const [proposal] = refused
      ? await this.database.db
          .update(aiProposals)
          .set(values)
          .where(and(eq(aiProposals.id, refused.id), eq(aiProposals.status, 'pending')))
          .returning()
      : await this.database.db
          .insert(aiProposals)
          .values({
            ...values,
            projectId,
            documentId,
            chatId: chat.id,
            promptSummary: request.instruction,
            findings: [],
            createdBy: userId,
          })
          .returning();
    if (!proposal) throw new ConflictException('That proposal is no longer open. Ask again.');
    return {
      proposal,
      chatId: chat.id,
      resolvedMode: resolved,
      applied: false,
      validation: { ok: true, errors: [] },
      // Normal provider context is disclosed in AI settings, not treated as a warning.
      externalProviderWarning: null,
      contextNotice: prompt.partial
        ? 'This document is too long to send whole. The AI saw its headings and the parts closest to your request.'
        : null,
    };
  }

  /** The user's own pending operations, which the editor could not run. */
  private async refusedActions(
    projectId: string,
    documentId: string,
    userId: string,
    proposalId: string,
  ) {
    const proposal = await this.ai.getProposal(projectId, proposalId, userId);
    const actions = officeActionsRevisionSchema.safeParse(proposal.ops[0]);
    if (proposal.documentId !== documentId || proposal.status !== 'pending' || !actions.success)
      throw new BadRequestException('That proposal cannot be corrected');
    return { id: proposal.id, items: actions.data.items };
  }

  async authorize(
    projectId: string,
    proposalId: string,
    userId: string,
    role: ProjectRole,
    accessToken: string,
    complete = false,
  ) {
    if (!canEditContent(role)) throw new ForbiddenException('Contributor role required');
    const proposal = await this.ai.getProposal(projectId, proposalId, userId);
    if (proposal.status !== 'pending' || proposal.ops.length !== 1)
      throw new BadRequestException('Proposal cannot be applied');
    const parsed = z
      .union([officeTextRevisionSchema, officeActionsRevisionSchema])
      .safeParse(proposal.ops[0]);
    if (!parsed.success) throw new BadRequestException('This is not an office proposal');
    const revision = parsed.data;
    const session = await this.office.sessionForToken(proposal.documentId, accessToken);
    if (
      session.userId !== userId ||
      session.projectId !== projectId ||
      session.permission !== 'write'
    )
      throw new ForbiddenException('A writable editor session is required');
    const document = await this.documents.get(projectId, proposal.documentId);
    if (!complete) {
      if (document.fileHash !== revision.fileHash || document.currentVersion !== revision.version)
        throw new ConflictException(
          'Document changed since this proposal. Generate a new proposal.',
        );
      return revision;
    }
    if (document.currentVersion <= revision.version || document.fileHash === revision.fileHash)
      throw new ConflictException('The editor has not saved the change yet.');
    const { file } = await this.office.download(projectId, proposal.documentId);
    const analysis = await extractDocumentAnalysis(file);
    // Formatting leaves no new text to look for; the editor confirmed each action changed something.
    if (
      analysis.fileHash !== document.fileHash ||
      (revision.type === 'office-text' &&
        !comparable(analysis.plainText).includes(comparable(revision.text)))
    ) {
      throw new ConflictException('The saved document does not contain the proposed text yet.');
    }
    await this.database.db
      .update(aiProposals)
      .set({ status: 'accepted' })
      .where(
        and(
          eq(aiProposals.id, proposalId),
          eq(aiProposals.projectId, projectId),
          eq(aiProposals.status, 'pending'),
        ),
      );
    return { ok: true };
  }
}
