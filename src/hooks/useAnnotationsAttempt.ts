import { useCallback, useSyncExternalStore } from 'react';

const attempts = new Map<string, number>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Attempt to load the manual annotations of a record. The viewer and the review of a case show the same annotations:
 * «Повторить» in one of them loads them again for both.
 */
export function useAnnotationsAttempt(ecgId: string): [attempt: number, retry: () => void] {
  const attempt = useSyncExternalStore(subscribe, () => attempts.get(ecgId) ?? 0);
  const retry = useCallback(() => {
    attempts.set(ecgId, (attempts.get(ecgId) ?? 0) + 1);
    for (const listener of listeners) listener();
  }, [ecgId]);
  return [attempt, retry];
}
