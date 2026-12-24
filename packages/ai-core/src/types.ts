import { z } from 'zod';

export const aiModeSchema = z.enum(['ask', 'edit', 'write', 'review']);
export type AiMode = z.infer<typeof aiModeSchema>;

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompleteOptions {
  model: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** How hard to think before replying. Ignored by models without the setting. */
  effort?: 'low' | 'medium' | 'high';
  /** Token counts for one call, when the provider reports them. */
  onUsage?: (usage: TokenUsage) => void;
}

export interface TokenUsage {
  inputTokens: number;
  /** Includes reasoning tokens, which providers bill as output. */
  outputTokens: number;
}

export interface StructuredCompleteOptions extends CompleteOptions {
  schemaHint: string;
  /** JSON Schema of the reply, for providers that can enforce one. */
  schema?: Record<string, unknown>;
  /** Asks for a streamed reply and receives its raw text as it arrives. */
  onText?: (delta: string) => void;
}

export interface ProviderModel {
  id: string;
  name: string;
}

export type ProviderErrorKind =
  | 'auth'
  | 'access'
  | 'model'
  | 'quota'
  | 'unavailable'
  | 'timeout'
  | 'network'
  | 'truncated'
  | 'blocked'
  | 'invalid_reply'
  | 'request';

/** A provider failure with a message that is safe to show: it never carries provider content. */
export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    /** How long the provider asked callers to wait. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface AiProvider {
  readonly name: string;
  readonly isLocal: boolean;
  complete(messages: LlmMessage[], options: CompleteOptions): Promise<string>;
  completeStructured(messages: LlmMessage[], options: StructuredCompleteOptions): Promise<unknown>;
  listModels(signal?: AbortSignal): Promise<ProviderModel[]>;
  stream?(messages: LlmMessage[], options: CompleteOptions): AsyncIterable<string>;
}
