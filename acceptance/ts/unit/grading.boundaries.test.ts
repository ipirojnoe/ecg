// [CHK-TS-05] Grading boundary behaviour (kills surviving Stryker mutants in grading.ts).
// Runs against the CURRENT code: expected GREEN before and after the redesign (regression guard).
import { describe, expect, it } from 'vitest';
import { parseNumericInput, scoreMultiSelect, scoreNumeric } from '../../../src/education/grading';

describe('[CHK-TS-05] numeric tolerance is inclusive and strict outside', () => {
  const answer = { value: 370, tolerance: 20 };
  it('[CHK-TS-05] exact boundary values score full weight', () => {
    expect(scoreNumeric(390, answer, 40)).toBe(40);
    expect(scoreNumeric(350, answer, 40)).toBe(40);
  });
  it('[CHK-TS-05] values just outside the tolerance score zero', () => {
    expect(scoreNumeric(390.01, answer, 40)).toBe(0);
    expect(scoreNumeric(349.99, answer, 40)).toBe(0);
  });
  it('[CHK-TS-05] invalid answer keys never award points', () => {
    expect(scoreNumeric(370, { value: Number.NaN, tolerance: 20 }, 40)).toBe(0);
    expect(scoreNumeric(370, { value: 370, tolerance: -1 }, 40)).toBe(0);
    expect(scoreNumeric(370, { value: 370, tolerance: Number.POSITIVE_INFINITY }, 40)).toBe(0);
  });
});

describe('[CHK-TS-05] numeric input parsing accepts Russian decimal comma only in valid forms', () => {
  it('[CHK-TS-05] parses comma and dot decimals', () => {
    expect(parseNumericInput('370,5')).toBe(370.5);
    expect(parseNumericInput(' 370.5 ')).toBe(370.5);
    expect(parseNumericInput('.5')).toBe(0.5);
  });
  it('[CHK-TS-05] rejects garbage, units and multiple separators', () => {
    for (const bad of ['', ' ', '370 мс', '3,7,0', '1e3', 'abc', '--1', '0x10']) {
      expect(Number.isNaN(parseNumericInput(bad)), bad).toBe(true);
    }
    expect(Number.isNaN(parseNumericInput(null))).toBe(true);
    expect(Number.isNaN(parseNumericInput(Number.POSITIVE_INFINITY))).toBe(true);
  });
});

describe('[CHK-TS-05] partial multi-select scoring', () => {
  it('[CHK-TS-05] TP-FP proportional with floor at zero and cap at weight', () => {
    expect(scoreMultiSelect(['a', 'b'], ['a', 'b'], 60)).toBe(60);
    expect(scoreMultiSelect(['a'], ['a', 'b'], 60)).toBe(30);
    expect(scoreMultiSelect(['a', 'x'], ['a', 'b'], 60)).toBe(0);
    expect(scoreMultiSelect(['x', 'y'], ['a', 'b'], 60)).toBe(0);
    expect(scoreMultiSelect(['a', 'a', 'b'], ['a', 'b'], 60)).toBe(60);
  });
  it('[CHK-TS-05] without wrong-answer penalty only true positives count', () => {
    expect(scoreMultiSelect(['a', 'x'], ['a', 'b'], 60, false)).toBe(30);
  });
  it('[CHK-TS-05] empty key and invalid weight are handled explicitly', () => {
    expect(scoreMultiSelect(['a'], [], 60)).toBe(0);
    expect(() => scoreMultiSelect(['a'], ['a'], -1)).toThrow();
  });
});
