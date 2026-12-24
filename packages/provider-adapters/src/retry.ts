import { ProviderError, type AiProvider, type StructuredCompleteOptions } from '@delayance/ai-core';

/** A provider asking for longer than this is reported to the user instead of waited for. */
const LONGEST_WAIT = 20_000;

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason as Error);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason as Error);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Retries rate limits and outages with backoff. Nothing else is retried, and never a reply that has
 * already started to arrive.
 */
export function withRetries(
  provider: AiProvider,
  delays = [1_000, 3_000],
  onRetry?: (error: ProviderError, delayMs: number) => void,
): AiProvider {
  async function retry<T>(
    signal: AbortSignal | undefined,
    started: () => boolean,
    call: () => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await call();
      } catch (error) {
        const retryable =
          error instanceof ProviderError &&
          (error.kind === 'quota' || error.kind === 'unavailable') &&
          !started() &&
          attempt < delays.length;
        if (!retryable) throw error;
        const delay = Math.max(delays[attempt]!, error.retryAfterMs ?? 0);
        if (delay > LONGEST_WAIT) throw error;
        onRetry?.(error, delay);
        await wait(delay, signal);
      }
    }
  }
  return {
    name: provider.name,
    isLocal: provider.isLocal,
    complete: (messages, options) =>
      retry(
        options.signal,
        () => false,
        () => provider.complete(messages, options),
      ),
    completeStructured: (messages, options) => {
      let started = false;
      const tracked: StructuredCompleteOptions = options.onText
        ? {
            ...options,
            onText: (delta) => {
              started = true;
              options.onText!(delta);
            },
          }
        : options;
      return retry(
        options.signal,
        () => started,
        () => provider.completeStructured(messages, tracked),
      );
    },
    listModels: (signal) =>
      retry(
        signal,
        () => false,
        () => provider.listModels(signal),
      ),
  };
}
