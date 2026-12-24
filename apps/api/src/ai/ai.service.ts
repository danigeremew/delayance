import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import {
  createProvider,
  parseBaseUrl,
  PROVIDERS,
  providerInfo,
  supportsEffort,
  withRetries,
  type ProviderInfo,
} from '@delayance/provider-adapters';
import { aiSettingsSchema, geminiModelSchema } from '@delayance/validation';
import type { ProjectRole } from '@delayance/shared-types';
import { AppConfigService } from '../config/app-config.service';
import { decryptSecret, encryptSecret } from '../crypto/secrets';
import { DatabaseService } from '../database/database.service';
import {
  aiChats,
  aiCredentials,
  aiProposals,
  aiRequests,
  projectAiSettings,
  users,
} from '../database/schema';
import { DocumentsService } from '../documents/documents.service';

function titleFromInstruction(instruction: string) {
  const t = instruction.trim().replace(/\s+/g, ' ');
  return (t.slice(0, 60) || 'New chat') + (t.length > 60 ? '…' : '');
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly config: AppConfigService,
    private readonly documents: DocumentsService,
  ) {}

  private async credential(owner: { userId: string } | { projectId: string }, provider: string) {
    const row = await this.database.db.query.aiCredentials.findFirst({
      where: and(
        'userId' in owner
          ? eq(aiCredentials.userId, owner.userId)
          : eq(aiCredentials.projectId, owner.projectId),
        eq(aiCredentials.provider, provider),
      ),
    });
    return row?.encryptedKey ?? null;
  }

  /** The project's chosen provider and model, with the stored keys that could serve it. */
  private async selection(projectId: string, userId?: string, providerId?: string) {
    const row = await this.database.db.query.projectAiSettings.findFirst({
      where: eq(projectAiSettings.projectId, projectId),
    });
    const stored = PROVIDERS.find((item) => item.id === row?.provider)?.id ?? 'gemini';
    const info: ProviderInfo = providerInfo(providerId ?? stored);
    const model =
      (row?.provider === info.id && row.model) ||
      (info.id === 'gemini' ? this.config.env.GEMINI_MODEL : (info.defaultModel ?? ''));
    // A key for a project's own server is never taken from, or sent for, an account.
    const accountKey =
      userId && !info.customBaseUrl ? await this.credential({ userId }, info.id) : null;
    const projectKey = await this.credential({ projectId }, info.id);
    const serverKey = info.id === 'gemini' ? this.config.env.GEMINI_API_KEY : undefined;
    return { row, info, model, accountKey, projectKey, serverKey };
  }

  async getSettings(projectId: string, userId?: string) {
    const { row, info, model, accountKey, projectKey, serverKey } = await this.selection(
      projectId,
      userId,
    );
    const hasKey = Boolean(accountKey || projectKey || serverKey);
    return {
      projectId,
      policy: row?.policy ?? 'any',
      provider: info.id,
      model,
      supportsEffort: supportsEffort(info.id, model),
      baseUrl: row?.baseUrl ?? null,
      /** False while a required key or server address is missing. */
      hasApiKey: info.customBaseUrl ? Boolean(row?.baseUrl) : hasKey,
      hasAccountApiKey: Boolean(accountKey),
      keySource: accountKey ? 'account' : projectKey ? 'project' : serverKey ? 'server' : null,
      hasCustomApiKey: Boolean(projectKey),
      providers: PROVIDERS,
    };
  }

  private async storeKey(
    owner: { userId: string } | { projectId: string },
    provider: string,
    apiKey: string | null,
  ) {
    const column = 'userId' in owner ? aiCredentials.userId : aiCredentials.projectId;
    const id = 'userId' in owner ? owner.userId : owner.projectId;
    if (apiKey) {
      const encryptedKey = encryptSecret(apiKey, this.config.env.SECRETS_ENCRYPTION_KEY);
      await this.database.db
        .insert(aiCredentials)
        .values({ ...owner, provider, encryptedKey })
        .onConflictDoUpdate({
          target: [column, aiCredentials.provider],
          set: { encryptedKey, updatedAt: new Date() },
        });
    } else {
      await this.database.db
        .delete(aiCredentials)
        .where(and(eq(column, id), eq(aiCredentials.provider, provider)));
    }
    if (provider !== 'gemini') return;
    // The pre-credentials columns must not keep a copy of a replaced or removed key.
    if ('userId' in owner)
      await this.database.db
        .update(users)
        .set({ encryptedGeminiApiKey: null, updatedAt: new Date() })
        .where(eq(users.id, owner.userId));
    else
      await this.database.db
        .update(projectAiSettings)
        .set({ encryptedApiKey: null })
        .where(eq(projectAiSettings.projectId, owner.projectId));
  }

  async putSettings(projectId: string, input: unknown, userId?: string, role?: ProjectRole) {
    const parsed = aiSettingsSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Invalid AI settings');
    const settings = parsed.data;
    const existing = await this.database.db.query.projectAiSettings.findFirst({
      where: eq(projectAiSettings.projectId, projectId),
    });
    const current = PROVIDERS.find((item) => item.id === existing?.provider)?.id ?? 'gemini';
    const info = providerInfo(settings.provider ?? current);
    const model =
      settings.model ??
      (existing?.provider === info.id
        ? existing.model
        : info.id === 'gemini'
          ? this.config.env.GEMINI_MODEL
          : (info.defaultModel ?? ''));
    if (info.id === 'gemini' && !geminiModelSchema.safeParse(model).success)
      throw new BadRequestException('Use a Gemini model ID');

    const baseUrl = settings.baseUrl === undefined ? (existing?.baseUrl ?? null) : settings.baseUrl;
    const movesServer = baseUrl !== (existing?.baseUrl ?? null);
    const setsServerKey = info.customBaseUrl && settings.apiKey !== undefined;
    if ((movesServer || setsServerKey) && role !== 'owner')
      throw new ForbiddenException('Only the project owner can set the AI server and its key');
    if (movesServer && baseUrl) {
      try {
        parseBaseUrl(baseUrl);
      } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Invalid URL');
      }
    }
    const accountScope = settings.apiKeyScope === 'account' && !info.customBaseUrl;
    if (accountScope && !userId)
      throw new BadRequestException('An authenticated account is required to save an account key');

    const values = {
      projectId,
      provider: info.id,
      model,
      policy: settings.policy ?? existing?.policy ?? ('any' as const),
      baseUrl,
      updatedAt: new Date(),
    };
    await this.database.db
      .insert(projectAiSettings)
      .values(values)
      .onConflictDoUpdate({ target: projectAiSettings.projectId, set: values });
    // A key saved for one server is not sent to another.
    if (movesServer && !setsServerKey)
      await this.storeKey({ projectId }, 'openai-compatible', null);
    if (settings.apiKey !== undefined)
      await this.storeKey(
        accountScope ? { userId: userId! } : { projectId },
        info.id,
        settings.apiKey,
      );
    return this.getSettings(projectId, userId);
  }

  private async adapterFor(projectId: string, userId?: string, providerId?: string) {
    const { row, info, model, accountKey, projectKey, serverKey } = await this.selection(
      projectId,
      userId,
      providerId,
    );
    const localOnly = row?.policy === 'local_only';
    if (localOnly && !info.customBaseUrl) {
      throw new ForbiddenException(
        `This project allows local AI only. An editor must allow external AI in project settings before using ${info.label}.`,
      );
    }
    const encryptedKey = accountKey || projectKey;
    const apiKey = encryptedKey
      ? decryptSecret(encryptedKey, this.config.env.SECRETS_ENCRYPTION_KEY)
      : serverKey;
    if (info.keyRequired && !apiKey) {
      throw new BadRequestException(
        `${info.label} is not configured. ${
          info.id === 'gemini'
            ? 'Set GEMINI_API_KEY on the API server or configure a Gemini API key in AI settings.'
            : 'Add your API key in AI settings.'
        }`,
      );
    }
    try {
      const adapter = withRetries(
        createProvider({
          provider: info.id,
          apiKey,
          baseUrl: row?.baseUrl,
          network: {
            allowPrivate: this.config.env.AI_ALLOW_PRIVATE_BASE_URLS,
            requirePrivate: localOnly,
          },
        }),
        undefined,
        (error, delayMs) =>
          this.logger.warn(`${info.id} ${model}: ${error.kind}, retrying in ${delayMs} ms`),
      );
      return { adapter, model, provider: info.id, policy: row?.policy ?? ('any' as const) };
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'AI setup failed');
    }
  }

  async resolveProvider(projectId: string, userId?: string) {
    const resolved = await this.adapterFor(projectId, userId);
    if (!resolved.model) throw new BadRequestException('Choose a model in AI settings.');
    return { ...resolved, external: !resolved.adapter.isLocal };
  }

  async listModels(projectId: string, userId: string) {
    const { adapter } = await this.adapterFor(projectId, userId);
    try {
      return await adapter.listModels();
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Could not list models',
      );
    }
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

  /** Usage is bookkeeping: failing to store it must not fail the user's request. */
  async recordRequest(row: typeof aiRequests.$inferInsert) {
    try {
      await this.database.db.insert(aiRequests).values(row);
    } catch {
      this.logger.warn('Could not record AI usage');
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
