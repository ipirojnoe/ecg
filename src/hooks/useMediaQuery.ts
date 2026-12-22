import { useCallback, useSyncExternalStore } from 'react';

const listFor = (query: string) =>
  typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;

/** Whether the media query matches now; the component is drawn again when that changes. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = listFor(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => listFor(query)?.matches ?? false);
}

/** A phone in either orientation. */
export const PHONE_QUERY = '(max-width: 767.98px), (max-height: 500px) and (pointer: coarse)';
const DESKTOP_QUERY = '(min-width: 1200px)';

export type ScreenSize = 'phone' | 'tablet' | 'desktop';

export function useScreenSize(): ScreenSize {
  const phone = useMediaQuery(PHONE_QUERY);
  const desktop = useMediaQuery(DESKTOP_QUERY);
  return phone ? 'phone' : desktop ? 'desktop' : 'tablet';
}
