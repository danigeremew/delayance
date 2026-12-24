import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ProviderError, type AiProvider } from '@delayance/ai-core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AnthropicAdapter } from './anthropic';
import { GeminiAdapter } from './gemini';
import { addressAllowed, guardedRequest, parseBaseUrl } from './network';
import { OpenAiAdapter } from './openai';
import { createProvider, PROVIDERS, withRetries } from './index';

type Outcome = 'ok' | 'truncated' | 'blocked' | 'invalid';
const reply = '{"answer":"hi"}';
const json = (body: unknown, status = 200) => Response.json(body, { status });

/** Recorded reply shapes of each provider for the same four situations. */
const gemini = (outcome: Outcome) =>
  json({
    candidates: [
      {
        finishReason: { ok: 'STOP', truncated: 'MAX_TOKENS', blocked: 'SAFETY', invalid: 'STOP' }[
          outcome
        ],
        content: { parts: [{ text: outcome === 'invalid' ? 'not json' : reply }] },
      },
    ],
  });
const openai = (outcome: Outcome) =>
  json({
    choices: [
      {
        finish_reason: {
          ok: 'stop',
          truncated: 'length',
          blocked: 'content_filter',
          invalid: 'stop',
        }[outcome],
        message: { content: outcome === 'invalid' ? 'not json' : reply },
      },
    ],
  });
function claude(outcome: Outcome) {
  const stop = {
    ok: 'end_turn',
    truncated: 'max_tokens',
    blocked: 'refusal',
    invalid: 'end_turn',
  }[outcome];
  const events = [
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-6',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: outcome === 'invalid' ? 'not json' : reply },
    },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: stop, stop_sequence: null },
      usage: { output_tokens: 2 },
    },
    { type: 'message_stop' },
  ];
  return new Response(
    events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

type Send = (url: unknown, init?: { body?: unknown; signal?: AbortSignal | null }) => unknown;
const cases: [string, (send: Send) => AiProvider, (outcome: Outcome) => Response, string][] = [
  [
    'gemini',
    (send) => (vi.stubGlobal('fetch', send), new GeminiAdapter('key')),
    gemini,
    'gemini-3.8-flash',
  ],
  [
    'openai',
    (send) =>
      new OpenAiAdapter({
        apiKey: 'key',
        baseUrl: 'https://api.openai.com/v1',
        request: send as never,
      }),
    openai,
    'model-a',
  ],
  [
    'anthropic',
    (send) => new AnthropicAdapter('key', { fetch: send as typeof fetch, maxRetries: 0 }),
    claude,
    'claude-opus-5-6',
  ],
];
afterEach(() => vi.unstubAllGlobals());

describe.each(cases)('%s provider contract', (_, create, recorded, model) => {
  const messages = [
    { role: 'system' as const, content: 'Rules' },
    { role: 'user' as const, content: 'Hello' },
  ];
  const ask = (provider: AiProvider, signal?: AbortSignal) =>
    provider.completeStructured(messages, { model, schemaHint: '{}', signal });
  const failure = async (send: Send) =>
    ask(create(send)).then(
      () => undefined,
      (error: unknown) => error as ProviderError,
    );

  it('returns the structured reply', async () => {
    expect(await ask(create(async () => recorded('ok')))).toEqual({ answer: 'hi' });
  });

  it.each([
    ['truncated', 'truncated'],
    ['blocked', 'blocked'],
    ['invalid', 'invalid_reply'],
  ] as const)('reports a %s reply', async (outcome, kind) => {
    expect(await failure(async () => recorded(outcome))).toMatchObject({ kind });
  });

  it.each([
    [401, 'auth'],
    [429, 'quota'],
  ])('reports HTTP %s without provider content', async (status, kind) => {
    const error = await failure(async () =>
      json({ type: 'error', error: { type: 'x', message: 'private text' } }, status),
    );
    expect(error).toMatchObject({ kind });
    expect(error?.message).not.toContain('private text');
  });

  it('stops when cancelled', async () => {
    const controller = new AbortController();
    const provider = create(
      (_, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
          controller.abort();
        }),
    );
    await expect(ask(provider, controller.signal)).rejects.toThrow(/abort/i);
  });
});

const events = (payloads: unknown[]) =>
  new Response(
    payloads.map((p) => `data: ${typeof p === 'string' ? p : JSON.stringify(p)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );
const halves = ['{"answer":', '"hi"}'];
const geminiStream = (finish: boolean) =>
  events(
    halves.map((text, index) => ({
      candidates: [
        {
          content: { parts: [{ text }] },
          ...(finish && index === 1 ? { finishReason: 'STOP' } : {}),
        },
      ],
      usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, thoughtsTokenCount: 2 },
    })),
  );
const openaiStream = (finish: boolean) =>
  events([
    ...halves.map((content, index) => ({
      choices: [{ delta: { content }, finish_reason: finish && index === 1 ? 'stop' : null }],
    })),
    { choices: [], usage: { prompt_tokens: 7, completion_tokens: 5 } },
    '[DONE]',
  ]);

describe('streamed replies', () => {
  const streamed: [string, (send: Send) => AiProvider, () => Response, string, object][] = [
    [
      'gemini',
      cases[0]![1],
      () => geminiStream(true),
      'gemini-3.8-flash',
      { inputTokens: 7, outputTokens: 5 },
    ],
    [
      'openai',
      cases[1]![1],
      () => openaiStream(true),
      'model-a',
      { inputTokens: 7, outputTokens: 5 },
    ],
    [
      'anthropic',
      cases[2]![1],
      () => claude('ok'),
      'claude-opus-5-6',
      { inputTokens: 1, outputTokens: 2 },
    ],
  ];

  it.each(streamed)(
    '%s passes text on as it arrives and reports usage',
    async (_, create, recorded, model, usage) => {
      const deltas: string[] = [];
      const onUsage = vi.fn();
      const result = await create(async () => recorded()).completeStructured(
        [{ role: 'user', content: 'Hello' }],
        { model, schemaHint: '{}', onText: (delta) => deltas.push(delta), onUsage },
      );
      expect(result).toEqual({ answer: 'hi' });
      expect(deltas.join('')).toBe(reply);
      expect(onUsage).toHaveBeenCalledWith(usage);
    },
  );

  it.each([
    ['gemini', cases[0]![1], () => geminiStream(false), 'gemini-3.8-flash'],
    ['openai', cases[1]![1], () => openaiStream(false), 'model-a'],
  ] as const)('%s reports a stream that stops partway', async (_, create, recorded, model) => {
    await expect(
      create(async () => recorded()).completeStructured([{ role: 'user', content: 'Hello' }], {
        model,
        schemaHint: '{}',
        onText: () => {},
      }),
    ).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('accepts a whole reply from a server that ignores streaming', async () => {
    const result = await cases[1]![1](async () => openai('ok')).completeStructured(
      [{ role: 'user', content: 'Hello' }],
      { model: 'model-a', schemaHint: '{}', onText: () => {} },
    );
    expect(result).toEqual({ answer: 'hi' });
  });
});

describe('Gemini thinking', () => {
  it.each([
    ['gemini-4-helium', { thinkingLevel: 'low' }],
    ['gemini-3.8-flash', { thinkingLevel: 'low' }],
    ['gemini-2.5-flash', undefined],
  ])('%s is sent %o', async (model, expected) => {
    let body = '';
    const provider = cases[0]![1](async (_, init) => {
      body = String(init?.body);
      return gemini('ok');
    });
    await provider.completeStructured([{ role: 'user', content: 'Hello' }], {
      model,
      schemaHint: '{}',
    });
    expect(JSON.parse(body).generationConfig.thinkingConfig).toEqual(expected);
  });
});

describe('effort', () => {
  const sent = async (index: number, model: string, effort: 'high' | undefined) => {
    let body = '';
    const provider = cases[index]![1](async (_, init) => {
      body = String(init?.body);
      return cases[index]![2]('ok');
    });
    await provider.completeStructured([{ role: 'user', content: 'Hello' }], {
      model,
      schemaHint: '{}',
      effort,
    });
    return JSON.parse(body);
  };

  it('sends the chosen level the way each provider names it', async () => {
    expect((await sent(0, 'gemini-4-helium', 'high')).generationConfig.thinkingConfig).toEqual({
      thinkingLevel: 'high',
    });
    expect((await sent(1, 'gpt-5', 'high')).reasoning_effort).toBe('high');
    expect((await sent(2, 'claude-opus-5-6', 'high')).output_config).toEqual({ effort: 'high' });
  });

  it('leaves it out for models without the setting', async () => {
    expect((await sent(1, 'gpt-4o', 'high')).reasoning_effort).toBeUndefined();
    expect((await sent(2, 'claude-haiku-4-5', 'high')).output_config).toBeUndefined();
  });
});

describe('retries', () => {
  const provider = (...outcomes: (ProviderError | string)[]) => {
    const complete = vi.fn(async () => {
      const next = outcomes.shift()!;
      if (next instanceof ProviderError) throw next;
      return next;
    });
    const wrapped = withRetries({ complete } as unknown as AiProvider, [1, 1]);
    return { complete, run: () => wrapped.complete([], { model: 'm' }) };
  };
  const busy = new ProviderError('unavailable', 'busy');

  it('retries rate limits and outages', async () => {
    const fixture = provider(new ProviderError('quota', 'slow down'), busy, 'done');
    expect(await fixture.run()).toBe('done');
    expect(fixture.complete).toHaveBeenCalledTimes(3);
  });

  it('gives up after the last delay', async () => {
    const fixture = provider(busy, busy, busy, 'done');
    await expect(fixture.run()).rejects.toBe(busy);
    expect(fixture.complete).toHaveBeenCalledTimes(3);
  });

  it.each([
    new ProviderError('auth', 'bad key'),
    new ProviderError('quota', 'tomorrow', 3_600_000),
  ])('does not retry: $message', async (error) => {
    const fixture = provider(error, 'done');
    await expect(fixture.run()).rejects.toBe(error);
    expect(fixture.complete).toHaveBeenCalledTimes(1);
  });

  it('does not repeat a reply that has started to arrive', async () => {
    const completeStructured = vi.fn(async (_: unknown, options: { onText(d: string): void }) => {
      options.onText('partial');
      throw busy;
    });
    const wrapped = withRetries({ completeStructured } as unknown as AiProvider, [1]);
    await expect(
      wrapped.completeStructured([], { model: 'm', schemaHint: '{}', onText: () => {} }),
    ).rejects.toBe(busy);
    expect(completeStructured).toHaveBeenCalledTimes(1);
  });
});

describe('custom server addresses', () => {
  let server: Server;
  let url = '';
  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === '/v1/models') return void response.end('{"data":[{"id":"local-model"}]}');
      response.writeHead(302, { location: 'http://169.254.169.254/' }).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://localhost:${(server.address() as AddressInfo).port}/v1`;
  });
  afterAll(() => new Promise<void>((resolve) => void server.close(() => resolve())));

  it.each([
    ['127.0.0.1', {}, false],
    ['10.1.2.3', { allowPrivate: true }, true],
    ['::1', {}, false],
    ['::ffff:127.0.0.1', {}, false],
    ['169.254.169.254', { allowPrivate: true }, false],
    ['93.184.216.34', {}, true],
    ['93.184.216.34', { allowPrivate: true, requirePrivate: true }, false],
  ] as const)('%s with %o', (address, policy, allowed) => {
    expect(addressAllowed(address, policy)).toBe(allowed);
  });

  it('reaches a local server only when private addresses are allowed', async () => {
    const local = createProvider({
      provider: 'openai-compatible',
      baseUrl: url,
      network: { allowPrivate: true },
    });
    expect(await local.listModels()).toEqual([{ id: 'local-model', name: 'local-model' }]);
    await expect(
      createProvider({ provider: 'openai-compatible', baseUrl: url }).listModels(),
    ).rejects.toThrow('not allowed');
  });

  it('does not follow redirects and rejects odd URLs', async () => {
    const response = await guardedRequest({ allowPrivate: true })(`${url}/other`, {
      signal: AbortSignal.timeout(5_000),
    });
    expect(response.status).toBe(302);
    for (const bad of ['file:///etc/passwd', 'http://user:pass@host/', 'host/v1'])
      expect(() => parseBaseUrl(bad)).toThrow();
  });

  it('requires a key where the provider does', () => {
    for (const provider of PROVIDERS.filter((item) => item.keyRequired))
      expect(() => createProvider({ provider: provider.id })).toThrow('API key required');
    expect(() => createProvider({ provider: 'openai-compatible' })).toThrow('server URL');
  });
});
