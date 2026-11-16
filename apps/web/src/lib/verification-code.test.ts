import { describe, expect, it } from 'vitest';
import { emptyCode, insertDigits, isCompleteCode, removeDigit } from './verification-code';

describe('verification code entry', () => {
  it('writes a typed digit and advances focus', () => {
    expect(insertDigits(emptyCode(), 0, '4')).toEqual({
      digits: ['4', '', '', '', '', ''],
      focus: 1,
    });
  });

  it('ignores non-digits and clears the box', () => {
    const start = ['4', '2', '', '', '', ''];
    expect(insertDigits(start, 1, 'x')).toEqual({ digits: ['4', '', '', '', '', ''], focus: 1 });
  });

  it('spreads a pasted code across the boxes and drops extra digits', () => {
    expect(insertDigits(emptyCode(), 0, ' 123-456 789')).toEqual({
      digits: ['1', '2', '3', '4', '5', '6'],
      focus: 5,
    });
    expect(insertDigits(emptyCode(), 4, '987')).toEqual({
      digits: ['', '', '', '', '9', '8'],
      focus: 5,
    });
  });

  it('clears the current box, or the previous one when already empty', () => {
    const start = ['1', '2', '3', '', '', ''];
    expect(removeDigit(start, 2)).toEqual({ digits: ['1', '2', '', '', '', ''], focus: 2 });
    expect(removeDigit(start, 3)).toEqual({ digits: ['1', '2', '', '', '', ''], focus: 2 });
    expect(removeDigit(emptyCode(), 0)).toEqual({ digits: emptyCode(), focus: 0 });
  });

  it('reports a complete code only when all six digits are present', () => {
    expect(isCompleteCode(['1', '2', '3', '4', '5', '6'])).toBe(true);
    expect(isCompleteCode(['1', '2', '3', '4', '5', ''])).toBe(false);
  });
});
