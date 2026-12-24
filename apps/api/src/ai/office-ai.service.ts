import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  buildOfficeMessages,
  ProviderError,
  type LlmMessage,
  type OfficeAction,
  type OfficeTurn,
} from '@delayance/ai-core';
import type { DocumentAnalysis } from '@delayance/document-model';
import { extractDocumentAnalysis } from '@delayance/docx-engine';
import { officeAiRequestSchema, officeTextRevisionSchema } from '@delayance/validation';
import type { ProjectRole } from '@delayance/shared-types';
import { DatabaseService } from '../database/database.service';
import { aiProposals, projectMemoryItems, projectSources } from '../database/schema';
import { DocumentsService } from '../documents/documents.service';
import { OfficeService } from '../office/office.service';
import { canEditContent, roleAtLeast } from '../rbac/roles';
import { AiRequestLimiter } from './ai-request-limiter';
import { AiService } from './ai.service';
import { answerStream } from './answer-stream';

const replySchema = z.object({
  action: z.enum(['answer', 'edit', 'write', 'review', 'clarify']).optional(),
  target: z
    .object({ from: z.number().int().positive(), to: z.number().int().positive() })
    .nullish(),
  answer: z.string().max(100000).default(''),
  text: z.string().max(100000).default(''),
  citedSourceIds: z.array(z.string().uuid()).max(100).default([]),
});

/** The same shape as `replySchema`, for providers that can enforce one. */
function replyJsonSchema(allowed: OfficeAction[]) {
  const text = { type: 'string' };
  const paragraph = { type: 'integer' };
  return {
    type: 'object',
    additionalProperties: false,
    required: ['action', 'answer', 'text', 'target', 'citedSourceIds'],
    properties: {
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

/** Stored replies of one chat as turns for the model, oldest first. */
function chatHistory(rows: Awaited<ReturnType<AiService['listProposals']>>): OfficeTurn[] {
  const outcomes = { pending: 'not applied', accepted: 'accepted', rejected: 'discarded' } as const;
  return rows
    .filter((row) => row.mode !== 'auto')
    .map((row) => {
      const revision = officeTextRevisionSchema.safeParse(row.ops[0]);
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
    const history = existing
      ? chatHistory(await this.ai.listProposals(projectId, documentId, userId, existing.id))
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
      edit: ['edit' as const, 'clarify' as const],
      auto: [
        'answer' as const,
        ...(roleAtLeast(role, 'reviewer') ? ['review' as const] : []),
        ...(canEditContent(role) ? ['edit' as const] : []),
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
        schemaHint:
          '{"action":"...","answer":"...","text":"...","target":{"from":1,"to":1},"citedSourceIds":[]}',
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
    let reply: z.infer<typeof replySchema> | null;
    try {
      reply = await askOrNull(prompt.messages);
      // Providers follow a schema with different strictness, so one repair is allowed.
      if (!reply) {
        onEvent?.({ type: 'reset' });
        reply = await askOrNull([
          ...prompt.messages,
          {
            role: 'user',
            content:
              'Your previous reply was not valid. Reply again with JSON only, in the requested shape.',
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
    const resolved = action === 'answer' || action === 'clarify' ? 'ask' : action;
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
    const revision = editing
      ? officeTextRevisionSchema.parse({
          type: 'office-text',
          action: action === 'edit' ? 'replace' : 'insert',
          originalText,
          ...(passage ? { passage } : {}),
          text: paragraphs(reply.text),
          fileHash: analysis.fileHash,
          version: snapshot.version,
        })
      : null;
    const allowedSources = new Set(sources.map((item) => item.id));
    const [proposal] = await this.database.db
      .insert(aiProposals)
      .values({
        projectId,
        documentId,
        chatId: chat.id,
        mode: resolved,
        model,
        provider,
        promptSummary: request.instruction,
        answer: reply.answer,
        ops: revision ? [revision] : [],
        findings: [],
        citedSourceIds: reply.citedSourceIds.filter((id) => allowedSources.has(id)),
        createdBy: userId,
      })
      .returning();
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
    const parsed = officeTextRevisionSchema.safeParse(proposal.ops[0]);
    if (!parsed.success) throw new BadRequestException('This is not an office text proposal');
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
    if (
      analysis.fileHash !== document.fileHash ||
      !comparable(analysis.plainText).includes(comparable(revision.text))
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
