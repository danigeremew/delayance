import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import type { AppConfigService } from '../config/app-config.service';
import type { DatabaseService } from '../database/database.service';
import type { DocumentsService } from '../documents/documents.service';
import { AiService } from './ai.service';

function setup() {
  const filters: SQL[] = [];
  const record = (where: SQL) => {
    filters.push(where);
    return { orderBy: async () => [] };
  };
  const findFirst = vi.fn().mockImplementation(async ({ where }: { where: SQL }) => {
    filters.push(where);
    return undefined;
  });
  const db = {
    select: () => ({ from: () => ({ where: record }) }),
    query: { aiChats: { findFirst }, aiProposals: { findFirst } },
  };
  const service = new AiService(
    { db } as unknown as DatabaseService,
    {} as AppConfigService,
    { get: vi.fn() } as unknown as DocumentsService,
  );
  const dialect = new PgDialect();
  return { service, queries: () => filters.map((filter) => dialect.sqlToQuery(filter)) };
}

describe('AI chat privacy', () => {
  it('limits every chat and proposal lookup to its author', async () => {
    const { service, queries } = setup();
    await service.listChats('project', 'document', 'me');
    await service.listProposals('project', 'document', 'me', 'chat');
    await expect(service.getProposal('project', 'proposal', 'me')).rejects.toThrow('not found');
    await expect(service.rejectProposal('project', 'proposal', 'me')).rejects.toThrow('not found');
    await expect(
      service.updateChat({ projectId: 'project', userId: 'me', chatId: 'chat', archive: true }),
    ).rejects.toThrow('Chat not found');
    expect(queries()).toHaveLength(5);
    for (const query of queries()) {
      expect(query.sql).toContain('"created_by" =');
      expect(query.params).toContain('me');
    }
  });
});
