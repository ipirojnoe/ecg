/** Russian number and unit formatting: the only place where numbers become text (plan section 15.2). */
const NBSP = '\u00a0';
const MINUS = '\u2212';
const EMPTY = '—';

/** Decimal comma, no-break spaces between thousands, «−» for negative numbers, «—» for a missing value. */
export function formatNumber(value: number, digits = 0): string {
  if (!Number.isFinite(value)) return EMPTY;
  const [whole, fraction] = Math.abs(value).toFixed(digits).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, NBSP);
  const text = fraction ? `${grouped},${fraction}` : grouped;
  return value < 0 && /[1-9]/.test(text) ? `${MINUS}${text}` : text;
}

/** A number with its unit; the line never breaks between them. */
export function formatUnit(value: number, unit: string, digits = 0): string {
  return Number.isFinite(value) ? `${formatNumber(value, digits)}${NBSP}${unit}` : EMPTY;
}

export const formatMs = (value: number, digits = 0) => formatUnit(value, 'мс', digits);
export const formatMv = (value: number) => formatUnit(value, 'мВ', 2);
export const formatBpm = (value: number, digits = 0) => formatUnit(value, 'уд/мин', digits);
export const formatHz = (value: number) => formatUnit(value, 'Гц');
export const formatSeconds = (value: number, digits = 1) => formatUnit(value, 'с', digits);
export const formatMmPerSec = (value: number) => formatUnit(value, 'мм/с');
export const formatMmPerMv = (value: number) => formatUnit(value, 'мм/мВ');
export const formatMm = (value: number) => formatUnit(value, 'мм', wholeOr(value, 1));
export const formatZoom = (value: number) => `${formatNumber(value, 2)}×`;

/** «75%», «33,3%». */
export const formatPercent = (value: number) =>
  Number.isFinite(value) ? `${formatNumber(value, wholeOr(value, 1))}%` : EMPTY;

/** Points are whole numbers or have one decimal after partial credit. */
export const formatPoints = (value: number) => formatNumber(value, wholeOr(value, 1));

/** «2026-12-19» → «19.12.2026». */
export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : iso;
}

/** Form of a noun after a number: 1 случай, 2 случая, 5 случаев. */
export function pluralRu(count: number, [one, few, many]: readonly [string, string, string]): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** «5 случаев» with a no-break space. */
export function countRu(count: number, forms: readonly [string, string, string]): string {
  return `${formatNumber(count)}${NBSP}${pluralRu(count, forms)}`;
}

function wholeOr(value: number, digits: number): number {
  return Number.isInteger(value) ? 0 : digits;
}

/** Keeps a short name such as «ЭКГ № 042» on one line. */
export const noBreak = (text: string): string => text.replaceAll(' ', '\u00a0');
