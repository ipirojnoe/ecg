import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';
import type { EcgThemeName } from '../ecg/theme';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useProgress } from './ProgressContext';

const DARK_QUERY = '(prefers-color-scheme: dark)';

const ThemeContext = createContext<EcgThemeName>('light');

/** Applies the theme and the motion setting to <html>. `data-theme` is always the theme actually shown. */
export function ThemeController({ children }: { children: ReactNode }) {
  const { theme: setting, reduceMotion } = useProgress().progress.settings;
  const systemDark = useMediaQuery(DARK_QUERY);
  const theme: EcgThemeName = setting === 'system' ? (systemDark ? 'dark' : 'light') : setting;

  // Layout effect: the attribute must be in place before the ECG canvases draw in their own effects.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.reduceMotion = String(reduceMotion);
  }, [theme, reduceMotion]);

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/** Theme shown now: «как в системе» is already resolved. */
export function useTheme(): EcgThemeName {
  return useContext(ThemeContext);
}
