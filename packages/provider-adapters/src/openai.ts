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
import { combineSignals, parseJsonReply } from './shared';

const completionSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }),
      }),
    )
    .min(1),
});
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

  private async call(path: string, signal: AbortSignal, body?: unknown): Promise<unknown> {
    const send = this.input.request ?? fetch;
    const response = await send(`${this.input.baseUrl.replace(/\/+$/, '')}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(this.input.apiKey ? { Authorization: `Bearer ${this.input.apiKey}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal,
    }).catch((error: unknown) => {
      if (error instanceof ProviderError) throw error;
      const name = error instanceof Error ? error.name : '';
      if (name === 'AbortError') throw error;
      throw name === 'TimeoutError'
        ? new ProviderError('timeout', `${this.label} took too long to reply. Retry.`)
        : new ProviderError(
            'network',
            `Could not reach ${this.label}. Check the address and retry.`,
          );
    });
    // Provider error bodies can contain submitted content; never expose them.
    if (!response.ok) {
      const [kind, advice] = FAILURES[response.status] ?? [
        'request',
        'Check the provider settings.',
      ];
      throw new ProviderError(kind, `${this.label} request failed (${response.status}). ${advice}`);
    }
    return response.json().catch(() => {
      throw new ProviderError('invalid_reply', `${this.label} sent an unreadable reply`);
    });
  }

  private async chat(messages: LlmMessage[], options: CompleteOptions, structured: boolean) {
    const limit = options.maxTokens ?? 16_000;
    const parsed = completionSchema.safeParse(
      await this.call('/chat/completions', combineSignals(options.signal, 180_000), {
        model: options.model,
        messages,
        // Reasoning models reject sampling settings, so none are sent.
        ...(this.input.compatible ? { max_tokens: limit } : { max_completion_tokens: limit }),
        ...(structured ? { response_format: { type: 'json_object' } } : {}),
      }),
    );
    if (!parsed.success)
      throw new ProviderError('invalid_reply', `${this.label} sent an unexpected reply`);
    const { finish_reason: finish, message } = parsed.data.choices[0]!;
    if (finish === 'length')
      throw new ProviderError(
        'truncated',
        `${this.label} reached its reply limit. Ask for a shorter result and retry.`,
      );
    if (finish === 'content_filter' || message.refusal)
      throw new ProviderError('blocked', `${this.label} declined the request`);
    if (!message.content?.trim())
      throw new ProviderError('invalid_reply', `${this.label} returned no text`);
    return message.content;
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
    const parsed = modelsSchema.safeParse(
      await this.call('/models', combineSignals(signal, 30_000)),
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
