import { describe, expect, it } from 'vitest';
import {
  countRu,
  formatBpm,
  formatDate,
  formatMm,
  formatMs,
  formatMv,
  formatNumber,
  formatPercent,
  formatPoints,
  formatSeconds,
  formatZoom,
  noBreak,
} from '../../src/copy/format';

const RECORDS = ['цифровая запись', 'цифровые записи', 'цифровых записей'] as const;
/** No-break spaces are written as «_» below. */
const visible = (text: string) => text.replaceAll('\u00a0', '_');

describe('Russian number formats', () => {
  it.each([
    [formatNumber(1234567.891, 2), '1_234_567,89'],
    [formatNumber(-1.25, 1), '−1,3'],
    [formatNumber(-0.001, 2), '0,00'],
    [formatNumber(Number.NaN), '—'],
    [formatMs(123.4), '123_мс'],
    [formatMs(Number.POSITIVE_INFINITY), '—'],
    [formatMv(0.1234), '0,12_мВ'],
    [formatBpm(75, 1), '75,0_уд/мин'],
    [formatSeconds(0.2), '0,2_с'],
    [formatMm(99.5), '99,5_мм'],
    [formatZoom(1.5), '1,50×'],
    [formatPercent(75), '75%'],
    [formatPercent(33.3333), '33,3%'],
    [formatPercent(Number.NaN), '—'],
    [formatPoints(66.7), '66,7'],
    [formatDate('2026-12-19'), '19.12.2026'],
    [formatDate('неизвестно'), 'неизвестно'],
    [noBreak('ЭКГ № 042'), 'ЭКГ_№_042'],
  ])('%s', (text, expected) => {
    expect(visible(text)).toBe(expected);
  });

  it.each([
    [1, '1_цифровая запись'],
    [21, '21_цифровая запись'],
    [151, '151_цифровая запись'],
    [2, '2_цифровые записи'],
    [104, '104_цифровые записи'],
    [175, '175_цифровых записей'],
    [5, '5_цифровых записей'],
    [11, '11_цифровых записей'],
    [12, '12_цифровых записей'],
    [14, '14_цифровых записей'],
    [88, '88_цифровых записей'],
    [111, '111_цифровых записей'],
  ])('noun form after %i', (count, phrase) => {
    expect(visible(countRu(count, RECORDS))).toBe(phrase);
  });
});
