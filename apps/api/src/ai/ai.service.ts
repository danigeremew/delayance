import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { applyOperation } from '@delayance/document-engine';
import {
  buildIntentClassificationMessages,
  buildMessages,
  buildWriteStreamMessages,
  classifyAiIntent,
  packContext,
  parseIntentClassification,
  resolveDocumentOps,
  synthesizeWriteOpsFromText,
  validateAiProposal,
  type AiMode,
  type IntentClassification,
} from '@delayance/ai-core';
import { createProvider } from '@delayance/provider-adapters';
import { aiSettingsSchema } from '@delayance/validation';
import { documentSchema, type Document } from '@delayance/document-model';
import type { ProjectRole } from '@delayance/shared-types';
import { AppConfigService } from '../config/app-config.service';
import { decryptSecret, encryptSecret } from '../crypto/secrets';
import { DatabaseService } from '../database/database.service';
import {
  aiChats,
  aiProposals,
  comments,
  projectAiSettings,
  projectMemoryItems,
  projectSources,
  users,
} from '../database/schema';
import { DocumentsService } from '../documents/documents.service';
import { canEditContent, roleAtLeast } from '../rbac/roles';

function asDocument(content: unknown): Document {
  return documentSchema.parse(content) as Document;
}

function titleFromInstruction(instruction: string) {
  const t = instruction.trim().replace(/\s+/g, ' ');
  return (t.slice(0, 60) || 'New chat') + (t.length > 60 ? '…' : '');
}

@Injectable()
export class AiService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: AppConfigService,
    private readonly documents: DocumentsService,
  ) {}

  private async accountKey(userId?: string) {
    if (!userId) return null;
    const user = await this.database.db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { encryptedGeminiApiKey: true },
    });
    return user?.encryptedGeminiApiKey ?? null;
  }

  async getSettings(projectId: string, userId?: string) {
    const row = await this.database.db.query.projectAiSettings.findFirst({
      where: eq(projectAiSettings.projectId, projectId),
    });
    const gemini = row?.provider === 'gemini' ? row : undefined;
    const accountKey = await this.accountKey(userId);
    return {
      projectId,
      policy: row?.policy ?? 'any',
      provider: 'gemini',
      model: gemini?.model ?? this.config.env.GEMINI_MODEL,
      baseUrl: null,
      hasApiKey: Boolean(accountKey || gemini?.encryptedApiKey || this.config.env.GEMINI_API_KEY),
      hasAccountApiKey: Boolean(accountKey),
      keySource: accountKey
        ? 'account'
        : gemini?.encryptedApiKey
          ? 'project'
          : this.config.env.GEMINI_API_KEY
            ? 'server'
            : null,
      hasCustomApiKey: Boolean(gemini?.encryptedApiKey),
    };
  }

  async putSettings(projectId: string, input: unknown, userId?: string) {
    const parsed = aiSettingsSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Invalid Gemini settings');
    const settings = parsed.data;
    if (settings.apiKeyScope === 'account' && !userId)
      throw new BadRequestException('An authenticated account is required to save an account key');
    const accountScope = settings.apiKeyScope === 'account';
    const existing = await this.database.db.query.projectAiSettings.findFirst({
      where: eq(projectAiSettings.projectId, projectId),
    });
    const gemini = existing?.provider === 'gemini' ? existing : undefined;
    const encryptedApiKey =
      accountScope || settings.apiKey === undefined
        ? (gemini?.encryptedApiKey ?? null)
        : settings.apiKey
          ? encryptSecret(settings.apiKey, this.config.env.SECRETS_ENCRYPTION_KEY)
          : null;
    const values = {
      projectId,
      provider: 'gemini',
      model: settings.model ?? gemini?.model ?? this.config.env.GEMINI_MODEL,
      policy: settings.policy ?? existing?.policy ?? ('any' as const),
      baseUrl: null,
      encryptedApiKey,
      updatedAt: new Date(),
    };
    await this.database.db
      .insert(projectAiSettings)
      .values(values)
      .onConflictDoUpdate({
        target: projectAiSettings.projectId,
        set: {
          ...values,
          // Preserve the current database value when a request only changes model/policy.
          encryptedApiKey:
            accountScope || settings.apiKey === undefined
              ? sql`case when ${projectAiSettings.provider} = 'gemini' then ${projectAiSettings.encryptedApiKey} else null end`
              : encryptedApiKey,
        },
      });
    if (accountScope && settings.apiKey !== undefined) {
      await this.database.db
        .update(users)
        .set({
          encryptedGeminiApiKey: settings.apiKey
            ? encryptSecret(settings.apiKey, this.config.env.SECRETS_ENCRYPTION_KEY)
            : null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId!));
    }
    return this.getSettings(projectId, userId);
  }

  async resolveProvider(projectId: string, userId?: string) {
    const settings = await this.database.db.query.projectAiSettings.findFirst({
      where: eq(projectAiSettings.projectId, projectId),
    });
    if (settings?.policy === 'local_only') {
      throw new ForbiddenException(
        'This project allows local AI only. An editor must allow external AI in project settings before using Gemini.',
      );
    }
    const gemini = settings?.provider === 'gemini' ? settings : undefined;
    const encryptedKey = (await this.accountKey(userId)) || gemini?.encryptedApiKey;
    const apiKey = encryptedKey
      ? decryptSecret(encryptedKey, this.config.env.SECRETS_ENCRYPTION_KEY)
      : this.config.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new BadRequestException(
        'Gemini is not configured. Set GEMINI_API_KEY on the API server or configure a Gemini API key in AI settings.',
      );
    }
    return {
      adapter: createProvider({ provider: 'gemini', apiKey }),
      model: gemini?.model ?? this.config.env.GEMINI_MODEL,
      provider: 'gemini',
      policy: 'any' as const,
      external: true,
    };
  }

  /** Chats and their replies are private to the person who started them. */
  async listChats(projectId: string, documentId: string, userId: string) {
    await this.documents.get(projectId, documentId);
    const chats = await this.database.db
      .select()
      .from(aiChats)
      .where(
        and(
          eq(aiChats.projectId, projectId),
          eq(aiChats.documentId, documentId),
          eq(aiChats.createdBy, userId),
          isNull(aiChats.archivedAt),
        ),
      )
      .orderBy(desc(aiChats.updatedAt));

    return chats.map((c) => ({
      id: c.id,
      title: c.title,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
  }

  async createChat(input: {
    projectId: string;
    documentId: string;
    userId: string;
    title?: string;
  }) {
    await this.documents.get(input.projectId, input.documentId);
    const [chat] = await this.database.db
      .insert(aiChats)
      .values({
        projectId: input.projectId,
        documentId: input.documentId,
        title: input.title?.trim() || 'New chat',
        createdBy: input.userId,
      })
      .returning();
    if (!chat) throw new BadRequestException('Failed to create chat');
    return chat;
  }

  /** Keeps the list ordered by use and names a new chat after its first request. */
  async touchChat(chat: { id: string; title: string }, instruction: string) {
    const isDefaultTitle = chat.title === 'New chat' || chat.title === 'Earlier conversations';
    await this.database.db
      .update(aiChats)
      .set({
        updatedAt: new Date(),
        ...(isDefaultTitle ? { title: titleFromInstruction(instruction) } : {}),
      })
      .where(eq(aiChats.id, chat.id));
  }

  async updateChat(input: {
    projectId: string;
    userId: string;
    chatId: string;
    title?: string;
    archive?: boolean;
  }) {
    const chat = await this.database.db.query.aiChats.findFirst({
      where: and(
        eq(aiChats.id, input.chatId),
        eq(aiChats.projectId, input.projectId),
        eq(aiChats.createdBy, input.userId),
      ),
    });
    if (!chat) throw new NotFoundException('Chat not found');

    const [updated] = await this.database.db
      .update(aiChats)
      .set({
        ...(input.title !== undefined ? { title: input.title.trim() || chat.title } : {}),
        ...(input.archive ? { archivedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(aiChats.id, chat.id))
      .returning();
    return updated;
  }

  private async resolveChatId(input: {
    projectId: string;
    documentId: string;
    userId: string;
    chatId?: string;
    instruction: string;
  }) {
    if (input.chatId) {
      const chat = await this.database.db.query.aiChats.findFirst({
        where: and(
          eq(aiChats.id, input.chatId),
          eq(aiChats.projectId, input.projectId),
          eq(aiChats.documentId, input.documentId),
          eq(aiChats.createdBy, input.userId),
        ),
      });
      if (!chat) throw new BadRequestException('Chat not found for this document');
      await this.touchChat(chat, input.instruction);
      return chat.id;
    }

    const created = await this.createChat({
      projectId: input.projectId,
      documentId: input.documentId,
      userId: input.userId,
      title: titleFromInstruction(input.instruction),
    });
    return created.id;
  }

  async runMode(input: {
    projectId: string;
    documentId: string;
    userId: string;
    role: ProjectRole;
    mode: AiMode;
    instruction: string;
    nodeIds?: string[];
    chatId?: string;
  }) {
    this.assertModeAllowed(input.role, input.mode);
    return this.executeMode(input);
  }

  /**
   * Auto mode: classify intent, ask Edit vs Write when unclear, otherwise run the resolved mode.
   */
  async runAuto(input: {
    projectId: string;
    documentId: string;
    userId: string;
    role: ProjectRole;
    instruction: string;
    nodeIds?: string[];
    chatId?: string;
    /** When the user already answered an Edit vs Write clarification. */
    preferredMode?: 'edit' | 'write';
  }) {
    await this.documents.get(input.projectId, input.documentId);
    const chatId = await this.resolveChatId({
      projectId: input.projectId,
      documentId: input.documentId,
      userId: input.userId,
      chatId: input.chatId,
      instruction: input.instruction,
    });

    let classification: IntentClassification;

    if (input.preferredMode) {
      classification = {
        mode: input.preferredMode,
        needsClarification: false,
        reason: `User chose ${input.preferredMode}`,
        confidence: 'high',
      };
    } else {
      classification = await this.resolveIntent(input.projectId, input.instruction, input.userId);
    }

    if (classification.needsClarification || !classification.mode) {
      const [proposal] = await this.database.db
        .insert(aiProposals)
        .values({
          projectId: input.projectId,
          documentId: input.documentId,
          chatId,
          mode: 'auto',
          model: 'intent',
          provider: 'auto',
          promptSummary: input.instruction.slice(0, 500),
          contextNodeIds: input.nodeIds ?? [],
          answer:
            'Should I Edit existing document content, or Write new content?\n\n' +
            (classification.reason ? `(${classification.reason})` : ''),
          ops: [],
          findings: [],
          citedSourceIds: [],
          status: 'pending',
          createdBy: input.userId,
        })
        .returning();

      return {
        proposal,
        chatId,
        applied: false,
        needsClarification: true as const,
        clarification: 'edit_or_write' as const,
        resolvedMode: null,
        classification,
        validation: { ok: true, errors: [] as string[] },
        externalProviderWarning: null as string | null,
      };
    }

    const result = await this.executeMode({
      ...input,
      chatId,
      mode: classification.mode,
    });

    return {
      ...result,
      needsClarification: false as const,
      clarification: null,
      resolvedMode: classification.mode,
      classification,
    };
  }

  private assertModeAllowed(role: ProjectRole, mode: AiMode) {
    if (mode === 'ask') return;
    if (mode === 'review') {
      if (!roleAtLeast(role, 'reviewer')) {
        throw new ForbiddenException('Reviewer role required for review mode');
      }
      return;
    }
    if (!canEditContent(role)) {
      throw new ForbiddenException('Contributor role required to edit or write');
    }
  }

  async resolveIntent(
    projectId: string,
    instruction: string,
    userId?: string,
  ): Promise<IntentClassification> {
    const heuristic = classifyAiIntent(instruction);
    if (heuristic.needsClarification) return heuristic;
    if (heuristic.confidence === 'high') return heuristic;

    try {
      const { adapter, model } = await this.resolveProvider(projectId, userId);
      const messages = buildIntentClassificationMessages(instruction);
      const raw = await adapter.completeStructured(messages, {
        model,
        schemaHint:
          '{"mode":"ask"|"edit"|"write"|"review"|null,"needsClarification":false,"reason":"..."}',
        temperature: 0,
        maxTokens: 8192,
      });
      const parsed = parseIntentClassification(raw);
      if (parsed) return parsed;
    } catch {
      // Fall back to heuristics when classification call fails.
    }

    return heuristic;
  }

  private async executeMode(input: {
    projectId: string;
    documentId: string;
    userId: string;
    role: ProjectRole;
    mode: AiMode;
    instruction: string;
    nodeIds?: string[];
    chatId?: string;
  }) {
    this.assertModeAllowed(input.role, input.mode);
    const docRow = await this.documents.get(input.projectId, input.documentId);
    if (docRow.fileKey)
      throw new BadRequestException('Use the office AI endpoint for this document.');
    const content = asDocument(docRow.content);
    const chatId = await this.resolveChatId({
      projectId: input.projectId,
      documentId: input.documentId,
      userId: input.userId,
      chatId: input.chatId,
      instruction: input.instruction,
    });
    const { adapter, model, provider, external } = await this.resolveProvider(
      input.projectId,
      input.userId,
    );

    const memories = await this.database.db
      .select()
      .from(projectMemoryItems)
      .where(eq(projectMemoryItems.projectId, input.projectId));
    const sources = await this.database.db
      .select()
      .from(projectSources)
      .where(
        and(
          eq(projectSources.projectId, input.projectId),
          eq(projectSources.aiMayUse, true),
          eq(projectSources.outdated, false),
        ),
      );

    const pack = packContext({
      document: content,
      memoryItems: memories.map((m) => ({ kind: m.kind, content: m.body })),
      sourceTexts: sources.map((s) => ({
        id: s.id,
        title: s.title,
        text: s.textContent,
      })),
      nodeIds: input.nodeIds,
      includeAllRootIds: input.mode === 'edit',
      maxNodes: input.mode === 'edit' ? 48 : 12,
    });

    const messages = buildMessages(input.mode, input.instruction, pack);

    let answer: string | undefined;
    let raw: unknown = { answer: '', ops: [], findings: [], citedSourceIds: [] };
    let citedSourceIds: string[] = [];

    if (input.mode === 'ask') {
      raw = await adapter.completeStructured(messages, {
        model,
        schemaHint: '{"answer":"markdown answer","citedSourceIds":["source-uuid"]}',
      });
      const parsed = raw as { answer?: string; citedSourceIds?: string[] };
      answer = parsed.answer;
      const allowed = new Set(pack.sourceIds);
      citedSourceIds = (parsed.citedSourceIds ?? []).filter((id) => allowed.has(id));
    } else {
      raw = await adapter.completeStructured(messages, {
        model,
        schemaHint:
          input.mode === 'review'
            ? '{"findings":[{"nodeId":"uuid","severity":"info","message":"..."}],"ops":[],"answer":"..."}'
            : input.mode === 'write'
              ? '{"answer":"short summary","ops":[{"type":"insert","parentId":null,"position":"into","node":{"id":"uuid","type":"section","children":[{"id":"uuid","type":"heading","level":1,"content":[{"type":"text","text":"..."}]},{"id":"uuid","type":"paragraph","content":[{"type":"text","text":"..."}]}]}}]}'
              : '{"answer":"...","ops":[{"type":"replace","targetId":"...","node":{"id":"...","type":"paragraph","content":[{"type":"text","text":"..."}]}}]}',
      });
      answer = (raw as { answer?: string }).answer;
    }

    const validated =
      input.mode === 'ask'
        ? { ok: true, payload: raw as never, ops: [], errors: [] as string[] }
        : resolveDocumentOps(raw, content, input.role, input.mode, input.instruction);

    const findings =
      validated.payload?.findings ??
      (
        raw as {
          findings?: { nodeId?: string; severity?: string; message: string; suggestion?: string }[];
        }
      ).findings ??
      [];

    const shouldAutoApply =
      input.mode !== 'ask' &&
      validated.ok &&
      (validated.ops.length > 0 || (input.mode === 'review' && findings.length > 0));

    const [proposal] = await this.database.db
      .insert(aiProposals)
      .values({
        projectId: input.projectId,
        documentId: input.documentId,
        chatId,
        mode: input.mode,
        model,
        provider,
        promptSummary: input.instruction.slice(0, 500),
        contextNodeIds: pack.contextNodeIds,
        answer: answer ?? validated.payload?.answer ?? null,
        ops: validated.ops,
        findings,
        citedSourceIds,
        status: shouldAutoApply ? 'accepted' : 'pending',
        createdBy: input.userId,
      })
      .returning();

    if (shouldAutoApply) {
      await this.applyProposalOps({
        projectId: input.projectId,
        documentId: input.documentId,
        userId: input.userId,
        role: input.role,
        ops: validated.ops,
        findings,
        mode: input.mode,
      });
    }

    return {
      proposal,
      chatId,
      applied: shouldAutoApply,
      validation: { ok: validated.ok, errors: validated.errors },
      externalProviderWarning: external
        ? 'Document content may be sent to an external AI provider'
        : null,
    };
  }

  private async applyProposalOps(input: {
    projectId: string;
    documentId: string;
    userId: string;
    role: ProjectRole;
    ops: Parameters<typeof applyOperation>[1][];
    findings: { nodeId?: string; severity?: string; message: string; suggestion?: string }[];
    mode: string;
  }) {
    const docRow = await this.documents.get(input.projectId, input.documentId);
    let content = asDocument(docRow.content);

    for (const op of input.ops) {
      const result = applyOperation(content, op);
      if (!result.ok) {
        throw new BadRequestException(result.error ?? 'Failed to apply op');
      }
      content = result.document;
    }

    for (const finding of input.findings) {
      if (finding.nodeId && finding.message) {
        await this.database.db.insert(comments).values({
          documentId: input.documentId,
          anchorNodeId: finding.nodeId,
          body: `[AI Review:${finding.severity ?? 'info'}] ${finding.message}${finding.suggestion ? ` — ${finding.suggestion}` : ''}`,
          authorId: input.userId,
        });
      }
    }

    if (input.ops.length > 0) {
      await this.documents.patchContent(
        input.projectId,
        input.documentId,
        input.userId,
        input.role,
        {
          content,
          createVersion: true,
          versionReason: `ai.proposal.accept:${input.mode}`,
        },
      );
    }

    return content;
  }

  /**
   * Stream Write content as markdown tokens, then persist insert ops.
   * Yields SSE-friendly event objects.
   */
  async *streamWrite(input: {
    projectId: string;
    documentId: string;
    userId: string;
    role: ProjectRole;
    instruction: string;
    nodeIds?: string[];
    chatId?: string;
    /** When set (from Auto), skip intent classify and use this mode. */
    mode?: 'write' | 'auto';
    preferredMode?: 'edit' | 'write';
  }): AsyncGenerator<
    | { type: 'status'; message: string }
    | {
        type: 'clarification';
        proposal: unknown;
        chatId: string;
        clarification: 'edit_or_write';
      }
    | { type: 'token'; text: string }
    | {
        type: 'done';
        proposal: unknown;
        chatId: string;
        applied: boolean;
        resolvedMode: AiMode;
        document: Document | null;
        validation: { ok: boolean; errors: string[] };
        externalProviderWarning: string | null;
      }
    | { type: 'error'; message: string }
  > {
    try {
      let resolvedMode: AiMode = 'write';
      const chatId = await this.resolveChatId({
        projectId: input.projectId,
        documentId: input.documentId,
        userId: input.userId,
        chatId: input.chatId,
        instruction: input.instruction,
      });

      if (input.mode === 'auto' && !input.preferredMode) {
        yield { type: 'status', message: 'Choosing mode…' };
        const classification = await this.resolveIntent(
          input.projectId,
          input.instruction,
          input.userId,
        );
        if (classification.needsClarification || !classification.mode) {
          const [proposal] = await this.database.db
            .insert(aiProposals)
            .values({
              projectId: input.projectId,
              documentId: input.documentId,
              chatId,
              mode: 'auto',
              model: 'intent',
              provider: 'auto',
              promptSummary: input.instruction.slice(0, 500),
              contextNodeIds: input.nodeIds ?? [],
              answer:
                'Should I Edit existing document content, or Write new content?\n\n' +
                (classification.reason ? `(${classification.reason})` : ''),
              ops: [],
              findings: [],
              citedSourceIds: [],
              status: 'pending',
              createdBy: input.userId,
            })
            .returning();
          yield {
            type: 'clarification',
            proposal,
            chatId,
            clarification: 'edit_or_write',
          };
          return;
        }
        if (classification.mode !== 'write') {
          // Non-write modes: fall back to complete (no live typing).
          yield { type: 'status', message: `Running ${classification.mode}…` };
          const result = await this.executeMode({
            ...input,
            chatId,
            mode: classification.mode,
          });
          const docRow = result.applied
            ? await this.documents.get(input.projectId, input.documentId)
            : null;
          yield {
            type: 'done',
            proposal: result.proposal,
            chatId: result.chatId,
            applied: result.applied,
            resolvedMode: classification.mode,
            document: docRow ? asDocument(docRow.content) : null,
            validation: result.validation,
            externalProviderWarning: result.externalProviderWarning,
          };
          return;
        }
        resolvedMode = 'write';
      } else if (input.preferredMode === 'edit') {
        yield { type: 'status', message: 'Editing…' };
        const result = await this.executeMode({
          ...input,
          chatId,
          mode: 'edit',
        });
        const docRow = result.applied
          ? await this.documents.get(input.projectId, input.documentId)
          : null;
        yield {
          type: 'done',
          proposal: result.proposal,
          chatId: result.chatId,
          applied: result.applied,
          resolvedMode: 'edit',
          document: docRow ? asDocument(docRow.content) : null,
          validation: result.validation,
          externalProviderWarning: result.externalProviderWarning,
        };
        return;
      } else if (input.preferredMode === 'write') {
        resolvedMode = 'write';
      }

      this.assertModeAllowed(input.role, 'write');
      yield { type: 'status', message: 'Writing…' };

      const docRow = await this.documents.get(input.projectId, input.documentId);
      if (docRow.fileKey)
        throw new BadRequestException('Use the office AI endpoint for this document.');
      const content = asDocument(docRow.content);
      const { adapter, model, provider, external } = await this.resolveProvider(
        input.projectId,
        input.userId,
      );

      if (!adapter.stream) {
        // Provider cannot stream — fall back to complete write.
        const result = await this.executeMode({
          ...input,
          chatId,
          mode: 'write',
        });
        const next = result.applied
          ? await this.documents.get(input.projectId, input.documentId)
          : null;
        yield {
          type: 'done',
          proposal: result.proposal,
          chatId: result.chatId,
          applied: result.applied,
          resolvedMode: 'write',
          document: next ? asDocument(next.content) : null,
          validation: result.validation,
          externalProviderWarning: result.externalProviderWarning,
        };
        return;
      }

      const memories = await this.database.db
        .select()
        .from(projectMemoryItems)
        .where(eq(projectMemoryItems.projectId, input.projectId));
      const sources = await this.database.db
        .select()
        .from(projectSources)
        .where(
          and(
            eq(projectSources.projectId, input.projectId),
            eq(projectSources.aiMayUse, true),
            eq(projectSources.outdated, false),
          ),
        );

      const pack = packContext({
        document: content,
        memoryItems: memories.map((m) => ({ kind: m.kind, content: m.body })),
        sourceTexts: sources.map((s) => ({
          id: s.id,
          title: s.title,
          text: s.textContent,
        })),
        nodeIds: input.nodeIds,
        maxNodes: 12,
      });

      const messages = buildWriteStreamMessages(input.instruction, pack);
      let fullText = '';
      for await (const chunk of adapter.stream(messages, {
        model,
        temperature: 0.4,
        maxTokens: 4096,
      })) {
        fullText += chunk;
        yield { type: 'token', text: chunk };
      }

      const ops = synthesizeWriteOpsFromText(fullText);
      const validated = resolveDocumentOps(
        { answer: fullText.slice(0, 400), ops },
        content,
        input.role,
        'write',
        input.instruction,
      );

      const shouldAutoApply = validated.ok && validated.ops.length > 0;
      const [proposal] = await this.database.db
        .insert(aiProposals)
        .values({
          projectId: input.projectId,
          documentId: input.documentId,
          chatId,
          mode: resolvedMode,
          model,
          provider,
          promptSummary: input.instruction.slice(0, 500),
          contextNodeIds: pack.contextNodeIds,
          answer: fullText.slice(0, 2000) || validated.payload?.answer || null,
          ops: validated.ops,
          findings: [],
          citedSourceIds: [],
          status: shouldAutoApply ? 'accepted' : 'pending',
          createdBy: input.userId,
        })
        .returning();

      let nextDoc: Document | null = null;
      if (shouldAutoApply) {
        nextDoc = await this.applyProposalOps({
          projectId: input.projectId,
          documentId: input.documentId,
          userId: input.userId,
          role: input.role,
          ops: validated.ops,
          findings: [],
          mode: 'write',
        });
      }

      yield {
        type: 'done',
        proposal,
        chatId,
        applied: shouldAutoApply,
        resolvedMode: 'write',
        document: nextDoc,
        validation: { ok: validated.ok, errors: validated.errors },
        externalProviderWarning: external
          ? 'Document content may be sent to an external AI provider'
          : null,
      };
    } catch (err) {
      yield {
        type: 'error',
        message: err instanceof Error ? err.message : 'Stream failed',
      };
    }
  }

  async listProposals(projectId: string, documentId: string, userId: string, chatId?: string) {
    const conditions = [
      eq(aiProposals.projectId, projectId),
      eq(aiProposals.documentId, documentId),
      eq(aiProposals.createdBy, userId),
    ];
    if (chatId) conditions.push(eq(aiProposals.chatId, chatId));

    return this.database.db
      .select()
      .from(aiProposals)
      .where(and(...conditions))
      .orderBy(asc(aiProposals.createdAt));
  }

  async getProposal(projectId: string, proposalId: string, userId: string) {
    const row = await this.database.db.query.aiProposals.findFirst({
      where: and(
        eq(aiProposals.id, proposalId),
        eq(aiProposals.projectId, projectId),
        eq(aiProposals.createdBy, userId),
      ),
    });
    if (!row) throw new NotFoundException('Proposal not found');
    return row;
  }

  async acceptProposal(input: {
    projectId: string;
    proposalId: string;
    userId: string;
    role: ProjectRole;
  }) {
    if (!canEditContent(input.role)) throw new ForbiddenException();
    const proposal = await this.getProposal(input.projectId, input.proposalId, input.userId);
    if (proposal.status !== 'pending') {
      throw new BadRequestException('Proposal already resolved');
    }

    const docRow = await this.documents.get(input.projectId, proposal.documentId);
    if (docRow.fileKey)
      throw new BadRequestException('Legacy operations cannot modify an office-backed document.');
    const content = asDocument(docRow.content);

    const validated = validateAiProposal(
      { ops: proposal.ops, findings: proposal.findings, answer: proposal.answer ?? undefined },
      content,
      input.role,
    );
    if (!validated.ok) {
      throw new BadRequestException({ message: 'Invalid proposal', errors: validated.errors });
    }

    await this.applyProposalOps({
      projectId: input.projectId,
      documentId: proposal.documentId,
      userId: input.userId,
      role: input.role,
      ops: validated.ops,
      findings: validated.payload?.findings ?? [],
      mode: proposal.mode,
    });

    await this.database.db
      .update(aiProposals)
      .set({ status: 'accepted' })
      .where(eq(aiProposals.id, proposal.id));

    const updated = await this.documents.get(input.projectId, proposal.documentId);
    return { document: updated, proposalId: proposal.id };
  }

  async rejectProposal(projectId: string, proposalId: string, userId: string) {
    const proposal = await this.getProposal(projectId, proposalId, userId);
    if (proposal.status !== 'pending') {
      throw new BadRequestException('Proposal already resolved');
    }
    await this.database.db
      .update(aiProposals)
      .set({ status: 'rejected' })
      .where(eq(aiProposals.id, proposalId));
    return { ok: true };
  }
}
