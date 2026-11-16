/** Shortest password the API accepts (see `registerSchema` in @delayance/validation). */
export const MIN_PASSWORD_LENGTH = 8;

export type PasswordStrengthLevel = 0 | 1 | 2 | 3 | 4;

export interface PasswordStrength {
  /** 0 = too short to submit; 1–4 = weak to strong. */
  level: PasswordStrengthLevel;
  label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong';
}

const LABELS = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'] as const;

/**
 * A simple, deterministic hint shown under the signup password field. It only
 * guides the user; the API's minimum length is the actual rule.
 */
export function passwordStrength(password: string): PasswordStrength {
  if (password.length < MIN_PASSWORD_LENGTH) return { level: 0, label: LABELS[0] };
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((pattern) =>
    pattern.test(password),
  ).length;
  const points = variety + (password.length >= 12 ? 1 : 0);
  const level = Math.min(4, Math.max(1, points - 1)) as PasswordStrengthLevel;
  return { level, label: LABELS[level] };
}
