import { ProviderError } from '@delayance/ai-core';

export function combineSignals(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** Some servers wrap JSON in a code fence even when asked for JSON only. */
export function parseJsonReply(text: string, provider: string): unknown {
  const body = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text)?.[1] ?? text;
  try {
    return JSON.parse(body);
  } catch {
    throw new ProviderError('invalid_reply', `${provider} returned invalid JSON`);
  }
}
