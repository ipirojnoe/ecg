// [CHK-TS-06] Design-token contrast (task T3.1). Expected RED until src/styles/tokens.css exists.
// Parses the light (:root) and dark (:root[data-theme="dark"]) blocks and checks WCAG 2.2 ratios.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Theme = Record<string, string>;

function parseBlock(css: string, selector: string): Theme {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`selector ${selector} not found in tokens.css`);
  const end = css.indexOf('}', start);
  const body = css.slice(start, end);
  const out: Theme = {};
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) out[m[1]] = m[2].toLowerCase();
  return out;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

const css = readFileSync(join(process.cwd(), 'src/styles/tokens.css'), 'utf8');
const themes: Record<string, Theme> = {
  light: parseBlock(css, ':root'),
  dark: parseBlock(css, ':root[data-theme="dark"]'),
};

// [foreground, background, minimum ratio]
const PAIRS: [string, string, number][] = [
  ['--color-text', '--color-bg', 7],
  ['--color-text', '--color-surface', 7],
  ['--color-text-muted', '--color-surface', 4.5],
  ['--color-text-muted', '--color-bg', 4.5],
  ['--color-primary', '--color-surface', 4.5],
  ['--color-on-primary', '--color-primary', 4.5],
  ['--color-success-text', '--color-success-bg', 4.5],
  ['--color-warning-text', '--color-warning-bg', 4.5],
  ['--color-danger-text', '--color-danger-bg', 4.5],
  ['--color-focus-ring', '--color-bg', 3],
  ['--color-border-strong', '--color-surface', 3],
  ['--ecg-trace', '--ecg-paper', 7],
  ['--ecg-caliper', '--ecg-paper', 4.5],
  ['--ecg-label', '--ecg-paper', 4.5],
  ['--ecg-annotation-p', '--ecg-paper', 3],
  ['--ecg-annotation-qrs', '--ecg-paper', 3],
  ['--ecg-annotation-t', '--ecg-paper', 3],
];

describe('[CHK-TS-06] design tokens', () => {
  for (const [name, theme] of Object.entries(themes)) {
    for (const [fg, bg, min] of PAIRS) {
      it(`[CHK-TS-06] ${name}: ${fg} on ${bg} >= ${min}:1`, () => {
        expect(theme[fg], `${fg} missing in ${name}`).toBeDefined();
        expect(theme[bg], `${bg} missing in ${name}`).toBeDefined();
        expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(min);
      });
    }
    it(`[CHK-TS-06] ${name}: ECG grid is visible but subordinate to the trace`, () => {
      const minor = contrast(theme['--ecg-grid-minor'], theme['--ecg-paper']);
      const major = contrast(theme['--ecg-grid-major'], theme['--ecg-paper']);
      expect(minor).toBeGreaterThanOrEqual(1.1);
      expect(major).toBeGreaterThan(minor);
      expect(major).toBeLessThan(contrast(theme['--ecg-trace'], theme['--ecg-paper']));
    });
  }
});
