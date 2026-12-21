import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { officeReleaseLockSchema } from '@delayance/validation';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { WopiController } from './office.controller';
import type { OfficeService } from './office.service';

function setup(permission: 'read' | 'write' = 'write') {
  const sessionForToken = vi.fn().mockResolvedValue({ permission });
  const unlock = vi.fn().mockResolvedValue({ ok: true });
  const controller = new WopiController({ sessionForToken, unlock } as unknown as OfficeService);
  const request = { query: { access_token: 'test-session' } } as unknown as Request;
  return { controller, request, sessionForToken, unlock };
}

describe('page-exit WOPI lock release', () => {
  it('verifies the document-scoped session and releases only the supplied lock', async () => {
    const { controller, request, sessionForToken, unlock } = setup();
    expect(await controller.releaseLock('doc', request, { lock: 'own-lock' })).toEqual({
      released: true,
    });
    expect(sessionForToken).toHaveBeenCalledWith('doc', 'test-session');
    expect(unlock).toHaveBeenCalledWith('doc', 'own-lock');
  });
  it('preserves another editor’s lock without returning its value', async () => {
    const { controller, request, unlock } = setup();
    unlock.mockResolvedValue({ ok: false, lock: 'other-editor-private-lock' });
    expect(await controller.releaseLock('doc', request, { lock: 'own-lock' })).toEqual({
      released: false,
    });
  });
  it('rejects viewers and invalid or expired sessions before unlocking', async () => {
    const viewer = setup('read');
    await expect(
      viewer.controller.releaseLock('doc', viewer.request, { lock: 'own-lock' }),
    ).rejects.toThrow('Read-only');
    expect(viewer.unlock).not.toHaveBeenCalled();
    const invalid = setup();
    invalid.sessionForToken.mockRejectedValue(new Error('Invalid session'));
    await expect(
      invalid.controller.releaseLock('doc', invalid.request, { lock: 'own-lock' }),
    ).rejects.toThrow('Invalid session');
    expect(invalid.unlock).not.toHaveBeenCalled();
  });
  it('validates form bodies before use', () => {
    const pipe = new ZodValidationPipe(officeReleaseLockSchema);
    expect(pipe.transform({ lock: 'own-lock' })).toEqual({ lock: 'own-lock' });
    for (const value of [
      {},
      { lock: '' },
      { lock: ['one', 'two'] },
      { lock: 'x'.repeat(1025) },
      { lock: 'own-lock', force: true },
    ]) {
      expect(() => pipe.transform(value)).toThrow('Validation failed');
    }
  });
});

describe('saved version on WOPI responses', () => {
  const version = `3:${'a'.repeat(64)}`;

  function harness(options: { permission?: 'read' | 'write'; locked?: boolean } = {}) {
    const office = {
      sessionForToken: vi.fn().mockResolvedValue({ permission: options.permission ?? 'write' }),
      getFile: vi.fn().mockResolvedValue({ file: Buffer.from('docx'), version }),
      getVersion: vi.fn().mockResolvedValue(version),
      lock: vi.fn().mockResolvedValue(options.locked ? { ok: false, lock: 'other' } : { ok: true }),
    };
    const headers = new Map<string, string>();
    const response = {
      setHeader: (name: string, value: string) => headers.set(name, value),
      status: vi.fn().mockReturnThis(),
      send: vi.fn(),
    } as unknown as Response;
    const request = (operation?: string) =>
      ({
        query: { access_token: 'session' },
        header: (name: string) =>
          name === 'x-wopi-override' ? operation : name === 'x-wopi-lock' ? 'mine' : undefined,
      }) as unknown as Request;
    return {
      controller: new WopiController(office as unknown as OfficeService),
      office,
      headers,
      response,
      request,
    };
  }

  it('sends the version that belongs to the returned bytes', async () => {
    const { controller, headers, response, request } = harness();
    await controller.getFile('doc', request(), response);
    expect(headers.get('X-Delayance-File-Version')).toBe(version);
  });

  it('reads the version only after the lock is held', async () => {
    const { controller, office, headers, response, request } = harness();
    await controller.fileOperation('doc', request('LOCK'), response);
    expect(headers.get('X-Delayance-File-Version')).toBe(version);
    expect(office.lock.mock.invocationCallOrder[0]!).toBeLessThan(
      office.getVersion.mock.invocationCallOrder[0]!,
    );
  });

  it('discloses no version on a conflict or to a read-only editor', async () => {
    for (const options of [{ locked: true }, { permission: 'read' as const }]) {
      const { controller, office, headers, response, request } = harness(options);
      await controller.fileOperation('doc', request('LOCK'), response);
      expect(headers.has('X-Delayance-File-Version')).toBe(false);
      expect(office.getVersion).not.toHaveBeenCalled();
    }
  });

  it('still reports an acquired lock when the version lookup fails', async () => {
    const { controller, office, headers, response, request } = harness();
    office.getVersion.mockRejectedValue(new Error('database unavailable'));
    await controller.fileOperation('doc', request('LOCK'), response);
    expect(response.status).toHaveBeenCalledWith(200);
    expect(headers.has('X-Delayance-File-Version')).toBe(false);
  });
});
