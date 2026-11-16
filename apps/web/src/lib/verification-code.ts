export const VERIFICATION_CODE_LENGTH = 6;

export function emptyCode(): string[] {
  return Array.from({ length: VERIFICATION_CODE_LENGTH }, () => '');
}

/**
 * Writes typed or pasted input into the code boxes starting at `index`.
 * Non-digits are ignored, extra digits are dropped, and the returned `focus`
 * is the box that should receive focus next.
 */
export function insertDigits(
  current: readonly string[],
  index: number,
  input: string,
): { digits: string[]; focus: number } {
  const digits = [...current];
  const incoming = input.replace(/\D/g, '');
  if (!incoming) {
    digits[index] = '';
    return { digits, focus: index };
  }
  let position = index;
  for (const digit of incoming) {
    if (position >= VERIFICATION_CODE_LENGTH) break;
    digits[position] = digit;
    position += 1;
  }
  return { digits, focus: Math.min(position, VERIFICATION_CODE_LENGTH - 1) };
}

/** Clears a box on Backspace, moving back one box when it was already empty. */
export function removeDigit(
  current: readonly string[],
  index: number,
): { digits: string[]; focus: number } {
  const digits = [...current];
  if (digits[index]) {
    digits[index] = '';
    return { digits, focus: index };
  }
  const previous = Math.max(0, index - 1);
  digits[previous] = '';
  return { digits, focus: previous };
}

export function isCompleteCode(digits: readonly string[]): boolean {
  return digits.length === VERIFICATION_CODE_LENGTH && digits.every((digit) => /^\d$/.test(digit));
}
