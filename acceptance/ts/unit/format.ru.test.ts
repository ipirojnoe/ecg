// [CHK-TS-01] Russian number/unit formatting (task T3.4). Expected RED until src/copy/format.ts exists.
// Typography rules: decimal comma; U+00A0 (no-break space) between number and unit and as thousands
// separator; Russian plural forms.
import { describe, expect, it } from 'vitest';
import {
  formatBpm,
  formatHz,
  formatMs,
  formatMv,
  formatNumber,
  formatSeconds,
  pluralRu,
} from '../../../src/copy/format';

const NBSP = ' ';

describe('[CHK-TS-01] numbers', () => {
  it('[CHK-TS-01] decimal comma and fixed fraction digits', () => {
    expect(formatNumber(1.5, 1)).toBe('1,5');
    expect(formatNumber(0.15, 2)).toBe('0,15');
    expect(formatNumber(370)).toBe('370');
    expect(formatNumber(-0.05, 2)).toBe('−0,05');
  });
  it('[CHK-TS-01] thousands separated by no-break space', () => {
    expect(formatNumber(1000)).toBe(`1${NBSP}000`);
    expect(formatNumber(1805.56, 1)).toBe(`1${NBSP}805,6`);
  });
  it('[CHK-TS-01] non-finite values render as an em dash', () => {
    expect(formatNumber(Number.NaN)).toBe('—');
    expect(formatMs(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('[CHK-TS-01] units', () => {
  it('[CHK-TS-01] ECG units with no-break space', () => {
    expect(formatMs(370)).toBe(`370${NBSP}мс`);
    expect(formatMs(369.6)).toBe(`370${NBSP}мс`);
    expect(formatMv(0.15)).toBe(`0,15${NBSP}мВ`);
    expect(formatMv(1)).toBe(`1,00${NBSP}мВ`);
    expect(formatBpm(75)).toBe(`75${NBSP}уд/мин`);
    expect(formatHz(500)).toBe(`500${NBSP}Гц`);
    expect(formatSeconds(10)).toBe(`10,0${NBSP}с`);
  });
});

describe('[CHK-TS-01] Russian plurals', () => {
  const forms: [string, string, string] = ['случай', 'случая', 'случаев'];
  it.each([
    [1, 'случай'],
    [2, 'случая'],
    [4, 'случая'],
    [5, 'случаев'],
    [11, 'случаев'],
    [12, 'случаев'],
    [14, 'случаев'],
    [21, 'случай'],
    [22, 'случая'],
    [25, 'случаев'],
    [101, 'случай'],
    [111, 'случаев'],
    [0, 'случаев'],
  ])('[CHK-TS-01] %i → %s', (n, expected) => {
    expect(pluralRu(n, forms)).toBe(expected);
  });
});
