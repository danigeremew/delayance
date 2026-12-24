import {
  ProviderError,
  type AiProvider,
  type CompleteOptions,
  type LlmMessage,
  type ProviderErrorKind,
  type ProviderModel,
  type StructuredCompleteOptions,
  type TokenUsage,
} from '@delayance/ai-core';
import { z } from 'zod';
import { combineSignals, parseJsonReply, retryAfterMs, sseData } from './shared';

const responseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(
              z.object({ text: z.string().optional(), thought: z.boolean().optional() }),
            ),
          })
          .optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
      thoughtsTokenCount: z.number().optional(),
    })
    .optional(),
});

function usageOf(value: unknown): TokenUsage | null {
  const usage = responseSchema.safeParse(value).data?.usageMetadata;
  return usage
    ? {
        inputTokens: usage.promptTokenCount ?? 0,
        outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
      }
    : null;
}

const finished = (value: unknown) =>
  Boolean(responseSchema.safeParse(value).data?.candidates?.[0]?.finishReason);

function responseText(value: unknown): string {
  const parsed = responseSchema.safeParse(value);
  if (!parsed.success) throw new ProviderError('invalid_reply', 'Invalid Gemini response');
  const data = parsed.data;
  const candidate = data.candidates?.[0];
  if (data.promptFeedback?.blockReason)
    throw new ProviderError('blocked', 'Gemini blocked the request');
  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw new ProviderError(
      'truncated',
      'Gemini reached its reply limit. Ask for a shorter result and retry.',
    );
  }
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
    throw new ProviderError(
      'blocked',
      'Gemini stopped before finishing the reply. Rephrase the request and retry.',
    );
  }
  return (
    candidate?.content?.parts
      .filter((part) => !part.thought)
      .map((part) => part.text ?? '')
      .join('') ?? ''
  );
}

/** Thinking levels exist from Gemini 3; older models reject the setting. */
const HAS_THINKING_LEVEL = /^gemini-(?:[3-9]|helium)/;

const INVALID_KEY = 'The API key is invalid. Replace it in AI settings.';

/** Reads only Google's machine-readable reason; the rest of the body is never used. */
async function isInvalidKey(response: Response): Promise<boolean> {
  const parsed = z
    .object({
      error: z.object({ details: z.array(z.object({ reason: z.string().optional() })) }),
    })
    .safeParse(await response.json().catch(() => null));
  return (
    parsed.success && parsed.data.error.details.some((item) => item.reason === 'API_KEY_INVALID')
  );
}

const KINDS: Record<number, ProviderErrorKind> = {
  401: 'auth',
  403: 'access',
  404: 'model',
  429: 'quota',
  500: 'unavailable',
  503: 'unavailable',
};

export function geminiRequestError(
  status: number,
  invalidKey = false,
  retryAfter?: number,
): ProviderError {
  if (invalidKey)
    return new ProviderError('auth', `Gemini request failed (${status}). ${INVALID_KEY}`);
  const advice: Record<number, string> = {
    400: 'Check your API key and whether the selected model supports this request.',
    401: INVALID_KEY,
    403: 'The API key lacks access. Check key restrictions, project permissions and regional availability.',
    404: 'This model is unavailable for your key. Choose a current text model in AI settings.',
    429: 'Quota or rate limit reached. Check Google AI Studio billing and quota, then retry.',
    500: 'Gemini had an internal error. Retry shortly.',
    503: 'Gemini is temporarily unavailable. Retry shortly.',
  };
  return new ProviderError(
    KINDS[status] ?? 'request',
    `Gemini request failed (${status}). ${advice[status] ?? 'Retry or check your Gemini project settings.'}`,
    retryAfter,
  );
}

export class GeminiAdapter implements AiProvider {
  readonly name = 'gemini';
  readonly isLocal = false;

  constructor(private readonly apiKey: string) {
    if (!apiKey.trim()) throw new Error('Gemini API key required');
  }

  private async request(
    messages: LlmMessage[],
    options: CompleteOptions,
    stream = false,
    structured = false,
  ) {
    if (!/^gemini-[a-zA-Z0-9._-]+$/.test(options.model)) {
      throw new Error('Use a Gemini model ID');
    }
    const system = messages.filter((message) => message.role === 'system');
    const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${options.model}:${method}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify({
          ...(system.length
            ? { systemInstruction: { parts: system.map((message) => ({ text: message.content })) } }
            : {}),
          contents: messages
            .filter((message) => message.role !== 'system')
            .map((message) => ({
              role: message.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: message.content }],
            })),
          generationConfig: {
            temperature: options.temperature ?? 0.2,
            maxOutputTokens: options.maxTokens ?? 8192,
            ...(structured ? { responseMimeType: 'application/json' } : {}),
            // The default is `high`, which keeps people waiting long before the first word.
            ...(HAS_THINKING_LEVEL.test(options.model)
              ? { thinkingConfig: { thinkingLevel: 'low' } }
              : {}),
          },
        }),
        // Long drafts stream past two minutes.
        signal: combineSignals(options.signal, 300_000),
      },
    ).catch((error: unknown) => {
      if (options.signal?.aborted) throw error;
      throw error instanceof Error && error.name === 'TimeoutError'
        ? new ProviderError(
            'timeout',
            'Gemini took too long to reply. Retry, or ask for a shorter result.',
          )
        : new ProviderError(
            'network',
            'Could not reach Gemini. Check the server network connection and retry.',
          );
    });
    // Provider error bodies can contain submitted content; never expose them.
    if (!response.ok) {
      throw geminiRequestError(
        response.status,
        response.status === 400 && (await isInvalidKey(response)),
        retryAfterMs(response.headers),
      );
    }
    return response;
  }

  async complete(messages: LlmMessage[], options: CompleteOptions): Promise<string> {
    const value = await this.read(await this.request(messages, options), options);
    const text = responseText(value);
    if (!text.trim()) throw new ProviderError('invalid_reply', 'Gemini returned no text');
    return text;
  }

  private async read(response: Response, options: CompleteOptions): Promise<unknown> {
    const value: unknown = await response.json();
    const usage = usageOf(value);
    if (usage) options.onUsage?.(usage);
    return value;
  }

  async completeStructured(
    messages: LlmMessage[],
    options: StructuredCompleteOptions,
  ): Promise<unknown> {
    const asked: LlmMessage[] = [
      ...messages,
      { role: 'user', content: `Respond with JSON only matching: ${options.schemaHint}` },
    ];
    if (!options.onText) {
      const response = await this.request(asked, options, false, true);
      return parseJsonReply(responseText(await this.read(response, options)), 'Gemini');
    }
    let text = '';
    for await (const delta of this.events(asked, options, true)) {
      text += delta;
      options.onText(delta);
    }
    return parseJsonReply(text, 'Gemini');
  }

  /** Text as it arrives. A stream that ends without saying why was cut off. */
  private async *events(
    messages: LlmMessage[],
    options: CompleteOptions,
    structured = false,
  ): AsyncIterable<string> {
    const response = await this.request(messages, options, true, structured);
    if (!response.body)
      throw new ProviderError('invalid_reply', 'Gemini stream response had no body');
    let usage: TokenUsage | null = null;
    let complete = false;
    let hasText = false;
    try {
      for await (const payload of sseData(response.body)) {
        let value: unknown;
        try {
          value = JSON.parse(payload);
        } catch {
          throw new ProviderError('invalid_reply', 'Invalid Gemini stream response');
        }
        usage = usageOf(value) ?? usage;
        complete ||= finished(value);
        const text = responseText(value);
        if (text) {
          hasText = true;
          yield text;
        }
      }
    } finally {
      if (usage) options.onUsage?.(usage);
    }
    if (!hasText) throw new ProviderError('invalid_reply', 'Gemini returned no text');
    if (structured && !complete)
      throw new ProviderError('unavailable', 'Gemini stopped replying partway. Retry.');
  }

  async listModels(signal?: AbortSignal): Promise<ProviderModel[]> {
    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
      { headers: { 'x-goog-api-key': this.apiKey }, signal: combineSignals(signal, 30_000) },
    ).catch(() => {
      throw new ProviderError('network', 'Could not reach Gemini.');
    });
    if (!response.ok) {
      throw geminiRequestError(
        response.status,
        response.status === 400 && (await isInvalidKey(response)),
      );
    }
    const parsed = z
      .object({
        models: z.array(
          z.object({
            name: z.string(),
            displayName: z.string().optional(),
            supportedGenerationMethods: z.array(z.string()).optional(),
          }),
        ),
      })
      .safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new ProviderError('invalid_reply', 'Invalid Gemini model list');
    return parsed.data.models
      .filter((model) => model.supportedGenerationMethods?.includes('generateContent'))
      .map((model) => {
        const id = model.name.replace(/^models\//, '');
        return { id, name: model.displayName ?? id };
      })
      .filter((model) => model.id.startsWith('gemini-') && !/image|tts|live|audio/.test(model.id));
  }

  stream(messages: LlmMessage[], options: CompleteOptions): AsyncIterable<string> {
    return this.events(messages, options);
  }
}
