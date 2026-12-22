/**
 * Canvas colours. The canvas cannot use CSS variables directly, so this module reads the --ecg-* tokens once per
 * theme. The constants below mirror `src/styles/tokens.css` for environments without computed styles (tests).
 */
export type EcgThemeName = 'light' | 'dark';

export interface EcgTheme {
  paper: string;
  gridMinor: string;
  gridMajor: string;
  trace: string;
  label: string;
  caliper: string;
  caliperAlt: string;
  annotationP: string;
  annotationQrs: string;
  annotationT: string;
  highlight: string;
}

export const ECG_TOKEN_NAMES: Record<keyof EcgTheme, string> = {
  paper: '--ecg-paper',
  gridMinor: '--ecg-grid-minor',
  gridMajor: '--ecg-grid-major',
  trace: '--ecg-trace',
  label: '--ecg-label',
  caliper: '--ecg-caliper',
  caliperAlt: '--ecg-caliper-alt',
  annotationP: '--ecg-annotation-p',
  annotationQrs: '--ecg-annotation-qrs',
  annotationT: '--ecg-annotation-t',
  highlight: '--ecg-highlight',
};

export const ECG_THEMES: Record<EcgThemeName, EcgTheme> = {
  light: {
    paper: '#fffdfb',
    gridMinor: '#f5d0d0',
    gridMajor: '#e39b9b',
    trace: '#14181b',
    label: '#4a5a64',
    caliper: '#00526d',
    caliperAlt: '#b45309',
    annotationP: '#1d4ed8',
    annotationQrs: '#a21caf',
    annotationT: '#15803d',
    highlight: '#b45309',
  },
  dark: {
    paper: '#14191c',
    gridMinor: '#1f2930',
    gridMajor: '#2d3c46',
    trace: '#5eead4',
    label: '#c3cbd0',
    caliper: '#87d0f5',
    caliperAlt: '#fbbf24',
    annotationP: '#60a5fa',
    annotationQrs: '#f0abfc',
    annotationT: '#a3e635',
    highlight: '#fbbf24',
  },
};

const cache = new Map<EcgThemeName, EcgTheme>();

/** Palette of a theme, read from the tokens once the document actually shows that theme. */
export function getEcgTheme(name: EcgThemeName, root: HTMLElement | null = documentRoot()): EcgTheme {
  const known = cache.get(name);
  if (known) return known;
  // Computed styles describe the theme on <html>; reading them for another theme would mix palettes.
  if (!root || root.dataset.theme !== name) return ECG_THEMES[name];
  const styles = getComputedStyle(root);
  const theme = { ...ECG_THEMES[name] };
  for (const key of Object.keys(ECG_TOKEN_NAMES) as (keyof EcgTheme)[]) {
    const value = styles.getPropertyValue(ECG_TOKEN_NAMES[key]).trim();
    if (value) theme[key] = value;
  }
  cache.set(name, theme);
  return theme;
}

function documentRoot(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.documentElement;
}
