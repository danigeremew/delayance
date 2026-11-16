import { describe, expect, it } from 'vitest';
import { envSchema, registerSchema } from './index';

describe('envSchema', () => {
  it('parses valid env', () => {
    const result = envSchema.parse({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      REDIS_URL: 'redis://localhost:6379',
      SECRETS_ENCRYPTION_KEY: '0'.repeat(64),
    });
    expect(result.STORAGE_DIR).toBe('storage');
    expect(result.API_PORT).toBe(48722);
    expect(
      envSchema.parse({
        DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
        REDIS_URL: 'redis://localhost:6379',
        SECRETS_ENCRYPTION_KEY: '0'.repeat(64),
        SMTP_HOST: '',
        SMTP_FROM: '',
      }).SMTP_FROM,
    ).toBeUndefined();
  });
});

describe('registerSchema', () => {
  const base = { email: ' Writer@Example.test ', password: 'Example-1234!' };

  it('accepts a single full name and drops the confirmation from the output', () => {
    expect(registerSchema.parse({ ...base, name: '  Ava Writer ' })).toEqual({
      email: 'writer@example.test',
      name: 'Ava Writer',
      password: 'Example-1234!',
    });
  });

  it('accepts a single-word name', () => {
    expect(registerSchema.parse({ ...base, name: 'Prince' }).name).toBe('Prince');
  });

  it('still accepts the older first and last name pair', () => {
    const parsed = registerSchema.parse({
      ...base,
      firstName: 'Ava',
      lastName: 'Writer',
      confirmPassword: 'Example-1234!',
    });
    expect(parsed.name).toBe('Ava Writer');
  });

  it('requires a name', () => {
    expect(registerSchema.safeParse(base).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, name: '   ' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, firstName: 'Ava' }).success).toBe(false);
  });

  it('rejects a confirmation that does not match', () => {
    const result = registerSchema.safeParse({ ...base, name: 'Ava', confirmPassword: 'other' });
    expect(result.success).toBe(false);
    expect(result.error?.flatten().fieldErrors.confirmPassword).toEqual(['Passwords do not match']);
  });

  it('enforces the password length', () => {
    expect(registerSchema.safeParse({ ...base, name: 'Ava', password: 'short' }).success).toBe(
      false,
    );
  });
});
