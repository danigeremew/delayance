import { ProviderError, type AiProvider } from '@delayance/ai-core';
import { AnthropicAdapter } from './anthropic';
import { GeminiAdapter } from './gemini';
import { guardedRequest, parseBaseUrl, type NetworkPolicy } from './network';
import { OpenAiAdapter } from './openai';

export { AnthropicAdapter } from './anthropic';
export { GeminiAdapter, geminiRequestError } from './gemini';
export { addressAllowed, guardedRequest, parseBaseUrl, type NetworkPolicy } from './network';
export { OpenAiAdapter } from './openai';
export { withRetries } from './retry';
export { supportsEffort } from './effort';

export type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'openai-compatible';

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  keyRequired: boolean;
  /** The project owner supplies the server address, and the key belongs to that project. */
  customBaseUrl: boolean;
  /** Used until a model is chosen; `null` means the user must pick one. */
  defaultModel: string | null;
}

/** Adding a provider means one adapter, one entry here and the shared contract tests. */
export const PROVIDERS: readonly ProviderInfo[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    keyRequired: true,
    customBaseUrl: false,
    defaultModel: 'gemini-3.8-flash',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    keyRequired: true,
    customBaseUrl: false,
    defaultModel: null,
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    keyRequired: true,
    customBaseUrl: false,
    defaultModel: 'claude-opus-5-6',
  },
  {
    id: 'openai-compatible',
    label: 'OpenAI-compatible server',
    keyRequired: false,
    customBaseUrl: true,
    defaultModel: null,
  },
];

export function providerInfo(id: string): ProviderInfo {
  const info = PROVIDERS.find((item) => item.id === id);
  if (!info) throw new ProviderError('request', 'Unknown AI provider');
  return info;
}

export function createProvider(input: {
  provider: string;
  apiKey?: string | null;
  baseUrl?: string | null;
  network?: NetworkPolicy;
}): AiProvider {
  const info = providerInfo(input.provider);
  if (info.keyRequired && !input.apiKey)
    throw new ProviderError('auth', `${info.label} API key required`);
  switch (info.id) {
    case 'gemini':
      return new GeminiAdapter(input.apiKey!);
    case 'anthropic':
      return new AnthropicAdapter(input.apiKey!);
    case 'openai':
      return new OpenAiAdapter({ apiKey: input.apiKey, baseUrl: 'https://api.openai.com/v1' });
    case 'openai-compatible': {
      if (!input.baseUrl)
        throw new ProviderError('request', 'The project owner must set the server URL first.');
      const network = input.network ?? {};
      return new OpenAiAdapter({
        apiKey: input.apiKey,
        baseUrl: parseBaseUrl(input.baseUrl).toString(),
        compatible: true,
        isLocal: Boolean(network.requirePrivate),
        request: guardedRequest(network),
      });
    }
  }
}
