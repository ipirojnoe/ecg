import { isValidIsoDate } from './progress/dates';
import { defaultProgress, NEW_SETTINGS_V2, type ProgressState, type ProgressV1 } from './progress/model';
import { ProgressV1Schema, ProgressV2Schema } from './progress/schema';

export { serializeProgress } from './progressSave';

export const CURRENT_PROGRESS_VERSION = 2;
export const MAX_PROGRESS_BYTES = 250_000;

const FORBIDDEN_KEYS: readonly string[] = ['__proto__', 'prototype', 'constructor'];

export type MigrationResult =
  { ok: true; progress: ProgressState; migratedFrom: 1 | 2 } | { ok: false; error: string };

function hasForbiddenKeys(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasForbiddenKeys);
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(
    ([key, nested]) => FORBIDDEN_KEYS.includes(key) || hasForbiddenKeys(nested),
  );
}

/** Version 1 did not count cases per day; what it does know is when each case was solved last. */
function dailyLogFromCases(cases: ProgressV1['cases']): ProgressState['dailyLog'] {
  const log: ProgressState['dailyLog'] = {};
  for (const { lastAt } of Object.values(cases))
    if (isValidIsoDate(lastAt)) log[lastAt] = (log[lastAt] ?? 0) + 1;
  return log;
}

/** Checks progress of any known version and brings it to the current one without losing a field (D-16). */
export function migrateProgress(input: unknown): MigrationResult {
  if (hasForbiddenKeys(input)) return { ok: false, error: 'Обнаружены запрещённые ключи' };
  const isV1 = (input as { version?: unknown } | null)?.version === 1;
  const parsed = isV1 ? ProgressV1Schema.safeParse(input) : ProgressV2Schema.safeParse(input);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return {
      ok: false,
      error: `Неверная структура прогресса: ${[issue.path.join('.'), issue.message].filter(Boolean).join(': ')}`,
    };
  }
  const { data } = parsed;
  if (data.version === 2) return { ok: true, progress: data, migratedFrom: 2 };
  return {
    ok: true,
    migratedFrom: 1,
    progress: {
      ...defaultProgress(),
      ...data,
      version: CURRENT_PROGRESS_VERSION,
      settings: { ...data.settings, ...NEW_SETTINGS_V2 },
      dailyLog: dailyLogFromCases(data.cases),
    },
  };
}

/** Reads an exported file or a stored string of any known version. */
export function parseProgress(raw: string): MigrationResult {
  if (typeof raw !== 'string') return { ok: false, error: 'Импортируемые данные должны быть строкой JSON' };
  if (raw.length > MAX_PROGRESS_BYTES) return { ok: false, error: 'Файл прогресса слишком большой' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { ok: false, error: `Некорректный JSON: ${e instanceof Error ? e.message : 'ошибка'}` };
  }
  return migrateProgress(data);
}
