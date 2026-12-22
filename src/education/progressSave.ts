import { defaultProgress, type ProgressState } from './progress/model';

/** Kept after the migration as a backup (D-16). */
export const PROGRESS_KEY_V1 = 'medical-ecg-progress-v1';
export const PROGRESS_KEY_V2 = 'medical-ecg-progress-v2';

/** `blocked`: the browser refused access. `damaged`: the stored text is not valid progress. */
export type StorageProblem = 'blocked' | 'damaged';

export interface LoadedProgress {
  progress: ProgressState;
  warnings: StorageProblem[];
}

export const serializeProgress = (progress: ProgressState): string => JSON.stringify(progress);

/** Not ok when the browser refused to store the progress (quota, private mode); it stays in memory. */
export function saveProgress(
  storage: Pick<Storage, 'setItem'> | null,
  progress: ProgressState,
): { ok: boolean } {
  if (!storage) return { ok: false };
  try {
    storage.setItem(PROGRESS_KEY_V2, serializeProgress(progress));
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * What can be said without reading the stored text: there is none, or the browser refuses access.
 * Null means that there is something to read with `loadProgress`.
 */
export function progressWithoutReading(storage: Pick<Storage, 'getItem'> | null): LoadedProgress | null {
  const fresh = (warnings: StorageProblem[]) => ({ progress: defaultProgress(), warnings });
  if (!storage) return fresh(['blocked']);
  try {
    return storage.getItem(PROGRESS_KEY_V2) || storage.getItem(PROGRESS_KEY_V1) ? null : fresh([]);
  } catch {
    return fresh(['blocked']);
  }
}
