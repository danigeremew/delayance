import {
  ProviderError,
  type AiProvider,
  type CompleteOptions,
  type LlmMessage,
  type ProviderErrorKind,
  type ProviderModel,
  type StructuredCompleteOptions,
} from '@delayance/ai-core';
import { z } from 'zod';
import type { HttpRequest } from './network';
import { supportsEffort } from './effort';
import { combineSignals, parseJsonReply, retryAfterMs, sseData } from './shared';

const completionSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }),
      }),
    )
    .min(1),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
});
const chunkSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        delta: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }).nullish(),
      }),
    )
    .nullish(),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
});
/** Local servers reject limits larger than their model's context. */
const COMPATIBLE_LIMIT = 16_000;
const modelsSchema = z.object({ data: z.array(z.object({ id: z.string() })) });

const FAILURES: Record<number, [ProviderErrorKind, string]> = {
  400: ['request', 'Check that the selected model supports this request.'],
  401: ['auth', 'The API key is invalid. Replace it in AI settings.'],
  403: ['access', 'The API key lacks access to this model or project.'],
  404: ['model', 'This model is unavailable. Choose another model in AI settings.'],
  429: ['quota', 'Quota or rate limit reached. Check billing and quota, then retry.'],
  500: ['unavailable', 'The provider had an internal error. Retry shortly.'],
  503: ['unavailable', 'The provider is temporarily unavailable. Retry shortly.'],
};

/** OpenAI's Chat Completions, which OpenRouter, Ollama and many servers also speak. */
export class OpenAiAdapter implements AiProvider {
  readonly name: string;
  private readonly label: string;

  constructor(
    private readonly input: {
      apiKey?: string | null;
      baseUrl: string;
      compatible?: boolean;
      isLocal?: boolean;
      request?: HttpRequest;
    },
  ) {
    this.name = input.compatible ? 'openai-compatible' : 'openai';
    this.label = input.compatible ? 'The AI server' : 'OpenAI';
  }

  get isLocal() {
    return Boolean(this.input.isLocal);
  }

  private failure(error: unknown, signal: AbortSignal): unknown {
    if (error instanceof ProviderError) return error;
    const reason = signal.aborted ? (signal.reason as Error) : error;
    const name = reason instanceof Error ? reason.name : '';
    if (name === 'AbortError') return reason;
    return name === 'TimeoutError'
      ? new ProviderError('timeout', `${this.label} took too long to reply. Retry.`)
      : new ProviderError('network', `Could not reach ${this.label}. Check the address and retry.`);
  }

  private async send(path: string, signal: AbortSignal, body?: unknown): Promise<Response> {
    const request = this.input.request ?? fetch;
    const response = await request(`${this.input.baseUrl.replace(/\/+$/, '')}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(this.input.apiKey ? { Authorization: `Bearer ${this.input.apiKey}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal,
    }).catch((error: unknown) => {
      throw this.failure(error, signal);
    });
    // Provider error bodies can contain submitted content; never expose them.
    if (!response.ok) {
      const [kind, advice] = FAILURES[response.status] ?? [
        'request',
        'Check the provider settings.',
      ];
      throw new ProviderError(
        kind,
        `${this.label} request failed (${response.status}). ${advice}`,
        retryAfterMs(response.headers),
      );
    }
    return response;
  }

  private json(response: Response, signal: AbortSignal): Promise<unknown> {
    return response.json().catch((error: unknown) => {
      if (signal.aborted) throw this.failure(error, signal);
      throw new ProviderError('invalid_reply', `${this.label} sent an unreadable reply`);
    });
  }

  private result(text: string | null | undefined, finish: string | null | undefined): string {
    if (finish === 'length')
      throw new ProviderError(
        'truncated',
        `${this.label} reached its reply limit. Ask for a shorter result and retry.`,
      );
    if (finish === 'content_filter')
      throw new ProviderError('blocked', `${this.label} declined the request`);
    if (!text?.trim()) throw new ProviderError('invalid_reply', `${this.label} returned no text`);
    return text;
  }

  private async readStream(
    body: ReadableStream<Uint8Array>,
    signal: AbortSignal,
    options: StructuredCompleteOptions,
  ): Promise<string> {
    let text = '';
    let finish: string | null = null;
    let refused = false;
    try {
      for await (const payload of sseData(body)) {
        if (payload === '[DONE]') break;
        let value: unknown;
        try {
          value = JSON.parse(payload);
        } catch {
          value = null;
        }
        const chunk = chunkSchema.safeParse(value);
        if (!chunk.success)
          throw new ProviderError('invalid_reply', `${this.label} sent an unexpected reply`);
        const usage = chunk.data.usage;
        if (usage)
          options.onUsage?.({
            inputTokens: usage.prompt_tokens,
            outputTokens: usage.completion_tokens,
          });
        const choice = chunk.data.choices?.[0];
        finish = choice?.finish_reason ?? finish;
        refused ||= Boolean(choice?.delta?.refusal);
        const delta = choice?.delta?.content;
        if (delta) {
          text += delta;
          options.onText!(delta);
        }
      }
    } catch (error) {
      throw this.failure(error, signal);
    }
    if (refused) throw new ProviderError('blocked', `${this.label} declined the request`);
    if (!finish)
      throw new ProviderError('unavailable', `${this.label} stopped replying partway. Retry.`);
    return this.result(text, finish);
  }

  private async chat(
    messages: LlmMessage[],
    options: StructuredCompleteOptions | (CompleteOptions & { onText?: undefined }),
    structured: boolean,
  ) {
    const limit = options.maxTokens ?? COMPATIBLE_LIMIT;
    const signal = combineSignals(options.signal, 300_000);
    const response = await this.send('/chat/completions', signal, {
      model: options.model,
      messages,
      // Reasoning models reject sampling settings, so none are sent.
      ...(this.input.compatible
        ? { max_tokens: Math.min(limit, COMPATIBLE_LIMIT) }
        : { max_completion_tokens: limit }),
      ...(structured ? { response_format: { type: 'json_object' } } : {}),
      ...(options.effort && supportsEffort(this.name, options.model)
        ? { reasoning_effort: options.effort }
        : {}),
      ...(options.onText ? { stream: true, stream_options: { include_usage: true } } : {}),
    });
    // Some servers ignore `stream` and answer in one piece.
    if (
      options.onText &&
      response.body &&
      response.headers.get('content-type')?.includes('text/event-stream')
    )
      return this.readStream(response.body, signal, options);
    const parsed = completionSchema.safeParse(await this.json(response, signal));
    if (!parsed.success)
      throw new ProviderError('invalid_reply', `${this.label} sent an unexpected reply`);
    const { usage } = parsed.data;
    if (usage)
      options.onUsage?.({
        inputTokens: usage.prompt_tokens,
        outputTokens: usage.completion_tokens,
      });
    const { finish_reason: finish, message } = parsed.data.choices[0]!;
    if (message.refusal) throw new ProviderError('blocked', `${this.label} declined the request`);
    return this.result(message.content, finish);
  }

  complete(messages: LlmMessage[], options: CompleteOptions): Promise<string> {
    return this.chat(messages, options, false);
  }

  async completeStructured(
    messages: LlmMessage[],
    options: StructuredCompleteOptions,
  ): Promise<unknown> {
    const text = await this.chat(
      [
        ...messages,
        { role: 'user', content: `Respond with JSON only matching: ${options.schemaHint}` },
      ],
      options,
      true,
    );
    return parseJsonReply(text, this.label);
  }

  async listModels(signal?: AbortSignal): Promise<ProviderModel[]> {
    const timed = combineSignals(signal, 30_000);
    const parsed = modelsSchema.safeParse(
      await this.json(await this.send('/models', timed), timed),
    );
    if (!parsed.success)
      throw new ProviderError('invalid_reply', `${this.label} sent an invalid model list`);
    // OpenAI lists embedding, speech and image models too; a custom server lists what it serves.
    return parsed.data.data
      .filter(
        ({ id }) =>
          this.input.compatible ||
          (/^(gpt|o\d|chatgpt)/.test(id) &&
            !/embedding|audio|realtime|transcribe|tts|image|search|moderation|instruct/.test(id)),
      )
      .map(({ id }) => ({ id, name: id }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }
}
