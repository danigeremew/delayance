import { describe, expect, it } from 'vitest';
import { passwordStrength } from './password-strength';

describe('passwordStrength', () => {
  it('flags passwords shorter than the API minimum', () => {
    expect(passwordStrength('')).toEqual({ level: 0, label: 'Too short' });
    expect(passwordStrength('Ab1!xyz')).toEqual({ level: 0, label: 'Too short' });
  });

  it('rates single-class passwords as weak, even when long', () => {
    expect(passwordStrength('password')).toEqual({ level: 1, label: 'Weak' });
    expect(passwordStrength('averylonglowercasepassword').label).toBe('Weak');
  });

  it('rises with character variety and length', () => {
    expect(passwordStrength('Password1').label).toBe('Fair');
    expect(passwordStrength('Password1!').label).toBe('Good');
    expect(passwordStrength('Example-1234!')).toEqual({ level: 4, label: 'Strong' });
  });
});
