/**
 * Early-access requests are front-end only for now: the landing page validates
 * the address and confirms locally. Nothing is sent or stored until an API
 * endpoint exists (move this check into @delayance/validation at that point).
 */

const MAX_EMAIL_LENGTH = 254;
// Deliberately simple: one "@", no spaces, and a dot in the domain.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type EarlyAccessResult = { ok: true; email: string } | { ok: false; error: string };

export function validateEarlyAccessEmail(input: string): EarlyAccessResult {
  const email = input.trim();
  if (!email) return { ok: false, error: 'Enter your email address.' };
  if (email.length > MAX_EMAIL_LENGTH)
    return { ok: false, error: 'That email address is too long.' };
  if (!EMAIL_PATTERN.test(email)) return { ok: false, error: 'Enter a valid email address.' };
  return { ok: true, email };
}
