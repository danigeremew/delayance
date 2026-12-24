import Anthropic from '@anthropic-ai/sdk';
import {
  ProviderError,
  type AiProvider,
  type CompleteOptions,
  type LlmMessage,
  type ProviderModel,
  type StructuredCompleteOptions,
} from '@delayance/ai-core';
import { supportsEffort } from './effort';
import { parseJsonReply, retryAfterMs } from './shared';

/** Models that can re-run a safety-declined request on another model within the same call. */
const WITH_FALLBACKS = /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/;
/** Models whose effort is stated even when none was chosen. */
const WITH_EFFORT = /^claude-(opus|sonnet)-5-[56]$/;

function providerError(error: unknown): unknown {
  const fail = (kind: ProviderError['kind'], message: string) => new ProviderError(kind, message);
  if (error instanceof ProviderError || error instanceof Anthropic.APIUserAbortError) return error;
  if (error instanceof Anthropic.APIConnectionTimeoutError)
    return fail('timeout', 'Claude took too long to reply. Retry, or ask for a shorter result.');
  if (error instanceof Anthropic.APIConnectionError)
    return fail(
      'network',
      'Could not reach Claude. Check the server network connection and retry.',
    );
  if (error instanceof Anthropic.AuthenticationError)
    return fail('auth', 'Claude rejected the API key. Replace it in AI settings.');
  if (error instanceof Anthropic.PermissionDeniedError)
    return fail('access', 'The Anthropic API key lacks access to this model.');
  if (error instanceof Anthropic.NotFoundError)
    return fail('model', 'This Claude model is unavailable. Choose another in AI settings.');
  if (error instanceof Anthropic.RateLimitError)
    return new ProviderError(
      'quota',
      'Claude rate limit reached. Wait a moment and retry.',
      retryAfterMs(error.headers),
    );
  if (error instanceof Anthropic.InternalServerError)
    return fail('unavailable', 'Claude is temporarily unavailable. Retry shortly.');
  if (error instanceof Anthropic.APIError)
    return fail(
      'request',
      `Claude request failed (${error.status ?? 'stream'}). Check the model and your Anthropic credit balance.`,
    );
  return error;
}

export class AnthropicAdapter implements AiProvider {
  readonly name = 'anthropic';
  readonly isLocal = false;
  private readonly client: Anthropic;

  constructor(apiKey: string, options: { fetch?: typeof fetch; maxRetries?: number } = {}) {
    if (!apiKey.trim()) throw new ProviderError('auth', 'Anthropic API key required');
    // `withRetries` retries every provider the same way, so the SDK does not add its own.
    this.client = new Anthropic({
      apiKey,
      authToken: null,
      timeout: 600_000,
      maxRetries: 0,
      ...options,
    });
  }

  /** Streamed so a long draft does not hit an HTTP timeout; only the whole reply is returned. */
  private async send(
    messages: LlmMessage[],
    options: CompleteOptions,
    schema?: Record<string, unknown>,
    onText?: (delta: string) => void,
  ): Promise<string> {
    const system = messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n');
    const output = {
      ...(supportsEffort('anthropic', options.model) &&
      (options.effort || WITH_EFFORT.test(options.model))
        ? { effort: options.effort ?? ('medium' as const) }
        : {}),
      ...(schema ? { format: { type: 'json_schema' as const, schema } } : {}),
    };
    const params = {
      model: options.model,
      max_tokens: options.maxTokens ?? 64_000,
      ...(system ? { system } : {}),
      messages: messages.flatMap((message) =>
        message.role === 'system' ? [] : [{ role: message.role, content: message.content }],
      ),
      ...(Object.keys(output).length ? { output_config: output } : {}),
    };
    const stream = WITH_FALLBACKS.test(options.model)
      ? this.client.beta.messages.stream(
          { ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' },
          { signal: options.signal },
        )
      : this.client.messages.stream(params, { signal: options.signal });
    if (onText)
      // The two stream types declare `on` differently, but both emit text the same way.
      (stream as { on(event: 'text', listener: (delta: string) => void): unknown }).on(
        'text',
        onText,
      );
    const reply = await stream.finalMessage().catch((error: unknown) => {
      throw providerError(error);
    });
    const { usage } = reply;
    options.onUsage?.({
      inputTokens:
        usage.input_tokens +
        (usage.cache_creation_input_tokens ?? 0) +
        (usage.cache_read_input_tokens ?? 0),
      outputTokens: usage.output_tokens,
    });
    const stop = String(reply.stop_reason);
    if (stop === 'refusal') throw new ProviderError('blocked', 'Claude declined the request');
    if (stop === 'max_tokens')
      throw new ProviderError(
        'truncated',
        'Claude reached its reply limit. Ask for a shorter result and retry.',
      );
    if (stop === 'schema_enforcement_failed')
      throw new ProviderError('invalid_reply', 'Claude returned an invalid reply');
    // Standard and fallback replies have different block unions; only text is read.
    const blocks: readonly { type: string; text?: string }[] = reply.content;
    const text = blocks.map((block) => (block.type === 'text' ? block.text : '')).join('');
    if (!text.trim()) throw new ProviderError('invalid_reply', 'Claude returned no text');
    return text;
  }

  complete(messages: LlmMessage[], options: CompleteOptions): Promise<string> {
    return this.send(messages, options);
  }

  async completeStructured(
    messages: LlmMessage[],
    options: StructuredCompleteOptions,
  ): Promise<unknown> {
    const text = await this.send(
      [
        ...messages,
        { role: 'user', content: `Respond with JSON only matching: ${options.schemaHint}` },
      ],
      options,
      options.schema,
      options.onText,
    );
    return parseJsonReply(text, 'Claude');
  }

  async listModels(signal?: AbortSignal): Promise<ProviderModel[]> {
    const models: ProviderModel[] = [];
    try {
      for await (const model of this.client.models.list({ limit: 100 }, { signal }))
        models.push({ id: model.id, name: model.display_name });
    } catch (error) {
      throw providerError(error);
    }
    return models;
  }
}
