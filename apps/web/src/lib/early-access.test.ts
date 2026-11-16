import { describe, expect, it } from 'vitest';
import { validateEarlyAccessEmail } from './early-access';

describe('validateEarlyAccessEmail', () => {
  it('accepts and trims a valid address', () => {
    expect(validateEarlyAccessEmail('  ava@example.test ')).toEqual({
      ok: true,
      email: 'ava@example.test',
    });
  });

  it('asks for an address when the field is empty', () => {
    expect(validateEarlyAccessEmail('   ')).toEqual({
      ok: false,
      error: 'Enter your email address.',
    });
  });

  it('rejects malformed addresses', () => {
    expect(validateEarlyAccessEmail('not-an-email')).toEqual({
      ok: false,
      error: 'Enter a valid email address.',
    });
  });

  it('rejects addresses longer than 254 characters', () => {
    const result = validateEarlyAccessEmail(`${'a'.repeat(250)}@x.io`);
    expect(result.ok).toBe(false);
  });
});
