import { describe, expect, it, vi } from 'vitest';
import { AiService } from './ai.service';
import { AppConfigService } from '../config/app-config.service';
import { DatabaseService } from '../database/database.service';
import { DocumentsService } from '../documents/documents.service';
import { createProjectSchema } from '../common/dto';
import { aiSettingsSchema } from '@delayance/validation';
import { PROVIDERS } from '@delayance/provider-adapters';
import { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { decryptSecret, encryptSecret } from '../crypto/secrets';

type Settings = {
  provider: string;
  model: string;
  policy: 'any' | 'local_only';
  baseUrl?: string | null;
};
const encryptionKey = 'a'.repeat(64);

/** Keys by `owner:provider`, where the owner is a user or project ID. */
type Keys = Map<string, string>;

function setup(row?: Settings, key = 'server-key', keys: Keys = new Map()) {
  const dialect = new PgDialect();
  const params = (where: SQL) => dialect.sqlToQuery(where).params as string[];
  let currentRow = row;
  const insert = vi.fn().mockImplementation(() => ({
    values: (values: Record<string, string>) => ({
      onConflictDoUpdate: async () => {
        if (values.encryptedKey)
          keys.set(`${values.userId ?? values.projectId}:${values.provider}`, values.encryptedKey);
        else currentRow = values as unknown as Settings;
      },
    }),
  }));
  return new AiService(
    {
      db: {
        query: {
          projectAiSettings: { findFirst: async () => currentRow },
          aiCredentials: {
            findFirst: async ({ where }: { where: SQL }) => {
              const found = keys.get(params(where).join(':'));
              return found ? { encryptedKey: found } : undefined;
            },
          },
        },
        insert,
        delete: () => ({ where: async (where: SQL) => void keys.delete(params(where).join(':')) }),
        update: () => ({ set: () => ({ where: async () => undefined }) }),
      },
    } as unknown as DatabaseService,
    {
      env: {
        GEMINI_API_KEY: key,
        GEMINI_MODEL: 'gemini-2.5-flash',
        SECRETS_ENCRYPTION_KEY: encryptionKey,
        AI_ALLOW_PRIVATE_BASE_URLS: false,
      },
    } as unknown as AppConfigService,
    {} as DocumentsService,
  );
}

const stored = (entries: [string, string][]): Keys =>
  new Map(entries.map(([owner, value]) => [owner, encryptSecret(value, encryptionKey)]));

describe('AI project settings', () => {
  it('creates projects without AI setup and rejects old provider payloads', () => {
    expect(createProjectSchema.parse({ name: 'New project' })).toEqual({
      name: 'New project',
      description: '',
    });
    expect(
      createProjectSchema.safeParse({
        name: 'New project',
        ai: { provider: 'ollama', model: 'llama3.2' },
      }).success,
    ).toBe(false);
  });
  it('rejects unknown providers and malformed models or server URLs', () => {
    for (const input of [{ provider: 'mystery' }, { baseUrl: 'not a url' }, { model: '../x y' }])
      expect(aiSettingsSchema.safeParse(input).success).toBe(false);
    expect(
      aiSettingsSchema.safeParse({ provider: 'anthropic', model: 'claude-opus-5-6' }).success,
    ).toBe(true);
  });
  it('uses server defaults without exposing the key', async () => {
    expect(await setup().getSettings('project')).toEqual({
      projectId: 'project',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      supportsEffort: false,
      policy: 'any',
      baseUrl: null,
      hasApiKey: true,
      hasCustomApiKey: false,
      hasAccountApiKey: false,
      keySource: 'server',
      providers: PROVIDERS,
    });
  });
  it('reads an unsupported stored provider as Gemini, keeping local-only policy', async () => {
    const service = setup({ provider: 'ollama', model: 'llama3.2', policy: 'local_only' }, '');
    expect(await service.getSettings('project')).toMatchObject({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      policy: 'local_only',
      hasApiKey: false,
    });
    await expect(service.resolveProvider('project')).rejects.toThrow('local AI only');
  });
  it('fails clearly when no Gemini key is configured', async () => {
    await expect(setup(undefined, '')['resolveProvider']('project')).rejects.toThrow(
      'Set GEMINI_API_KEY',
    );
  });
  it('supports an encrypted project Gemini key without a server key', async () => {
    const service = setup(
      { provider: 'gemini', model: 'gemini-2.5-pro', policy: 'any' },
      '',
      stored([['project:gemini', 'project-key']]),
    );
    expect(await service.resolveProvider('project')).toMatchObject({
      provider: 'gemini',
      model: 'gemini-2.5-pro',
    });
    expect(await service.getSettings('project')).toMatchObject({
      hasApiKey: true,
      hasCustomApiKey: true,
    });
  });

  it('keeps one account key per provider, isolated by user', async () => {
    const keys: Keys = new Map();
    const service = setup(undefined, '', keys);
    const saved = await service.putSettings(
      'project',
      { apiKey: 'personal-test-key', apiKeyScope: 'account' },
      'writer',
    );
    expect(saved).toMatchObject({ hasApiKey: true, keySource: 'account' });
    expect(JSON.stringify(saved)).not.toContain('personal-test-key');
    expect(decryptSecret(keys.get('writer:gemini')!, encryptionKey)).toBe('personal-test-key');
    await expect(service.resolveProvider('project', 'other-user')).rejects.toThrow(
      'Set GEMINI_API_KEY',
    );

    // Another provider needs its own key; the Gemini one is neither used nor lost.
    expect(await service.putSettings('project', { provider: 'anthropic' }, 'writer')).toMatchObject(
      {
        provider: 'anthropic',
        model: 'claude-opus-5-6',
        hasApiKey: false,
      },
    );
    await expect(service.resolveProvider('project', 'writer')).rejects.toThrow('not configured');
    await service.putSettings('project', { apiKey: 'other', apiKeyScope: 'account' }, 'writer');
    expect(await service.resolveProvider('project', 'writer')).toMatchObject({
      provider: 'anthropic',
      external: true,
    });
    await service.putSettings('project', { apiKey: null, apiKeyScope: 'account' }, 'writer');
    expect([...keys.keys()]).toEqual(['writer:gemini']);
    await expect(
      service.putSettings('project', { apiKey: 'key', apiKeyScope: 'account' }),
    ).rejects.toThrow('authenticated account');
  });

  it('asks for a model when the provider has no default', async () => {
    const service = setup(undefined, '', stored([['writer:openai', 'key']]));
    await service.putSettings('project', { provider: 'openai' }, 'writer');
    await expect(service.resolveProvider('project', 'writer')).rejects.toThrow('Choose a model');
  });

  it('lets only the owner set a server, and never sends it an account key', async () => {
    const keys = stored([['writer:openai-compatible', 'account-key']]);
    const service = setup(undefined, '', keys);
    const server = {
      provider: 'openai-compatible' as const,
      baseUrl: 'https://ai.example.test/v1',
      model: 'local-model',
    };
    await expect(service.putSettings('project', server, 'writer', 'editor')).rejects.toThrow(
      'Only the project owner',
    );
    await service.putSettings('project', { ...server, apiKey: 'server-key' }, 'writer', 'owner');
    expect(decryptSecret(keys.get('project:openai-compatible')!, encryptionKey)).toBe('server-key');
    expect(await service.getSettings('project', 'writer')).toMatchObject({
      hasAccountApiKey: false,
      keySource: 'project',
    });
    // An editor may still change the model, but not where the key goes.
    await service.putSettings('project', { model: 'second-model' }, 'writer', 'editor');
    await expect(
      service.putSettings('project', { apiKey: 'mine' }, 'writer', 'editor'),
    ).rejects.toThrow('Only the project owner');
    await service.putSettings(
      'project',
      { baseUrl: 'https://elsewhere.example.test/v1' },
      'writer',
      'owner',
    );
    expect(keys.has('project:openai-compatible')).toBe(false);
  });

  it('keeps local-only projects away from external providers', async () => {
    const service = setup(
      { provider: 'gemini', model: 'gemini-2.5-flash', policy: 'local_only' },
      'server-key',
    );
    await expect(service.resolveProvider('project', 'writer')).rejects.toThrow('local AI only');
  });

  it('validates settings before persistence', async () => {
    await expect(setup().putSettings('project', { provider: 'mystery' })).rejects.toThrow(
      'Invalid AI settings',
    );
    await expect(setup().putSettings('project', { model: 'llama3.2' })).rejects.toThrow(
      'Use a Gemini model ID',
    );
  });
});
