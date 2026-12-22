import { defaultProgress } from './progress/model';
import { parseProgress } from './progressMigration';
import { PROGRESS_KEY_V1, PROGRESS_KEY_V2, saveProgress, type LoadedProgress } from './progressSave';

export { PROGRESS_KEY_V1, PROGRESS_KEY_V2, saveProgress };

type ProgressStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Never throws. Progress of version 1 is moved to the new key once; the old entry stays untouched. */
export function loadProgress(storage: ProgressStorage | null): LoadedProgress {
  try {
    if (!storage) return { progress: defaultProgress(), warnings: ['blocked'] };
    const current = storage.getItem(PROGRESS_KEY_V2);
    const raw = current ?? storage.getItem(PROGRESS_KEY_V1);
    if (!raw) return { progress: defaultProgress(), warnings: [] };
    const parsed = parseProgress(raw);
    if (!parsed.ok) return { progress: defaultProgress(), warnings: ['damaged'] };
    if (current === null) saveProgress(storage, parsed.progress);
    return { progress: parsed.progress, warnings: [] };
  } catch {
    return { progress: defaultProgress(), warnings: ['blocked'] };
  }
}
