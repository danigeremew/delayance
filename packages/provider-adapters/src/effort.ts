/** Models that take an effort level. Others reject the setting, so it is never sent to them. */
const MODELS: Record<string, RegExp> = {
  // Thinking levels exist from Gemini 3.
  gemini: /^gemini-(?:[3-9]|helium)/,
  anthropic:
    /^claude-(?:fable-5(?:-[12])?|opus-(?:4-[5-8]|5(?:-[56])?)|sonnet-(?:4-6|5(?:-[56])?)|haiku-5-5)(?:-\d{8})?$/,
  // Reasoning models only, not their chat variants. Custom servers differ too much to guess.
  openai: /^(?:o\d|gpt-[5-9])(?!.*chat)/,
};

export function supportsEffort(provider: string, model: string): boolean {
  return MODELS[provider]?.test(model) ?? false;
}
