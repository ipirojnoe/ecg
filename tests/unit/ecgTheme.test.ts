import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ECG_THEMES, ECG_TOKEN_NAMES, getEcgTheme, type EcgTheme } from '../../src/ecg/theme';

const css = readFileSync('src/styles/tokens.css', 'utf-8');

/** Custom properties declared in the block that starts with the given selector. */
function tokens(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} is missing in tokens.css`).toBeGreaterThanOrEqual(0);
  const block = css.slice(start, css.indexOf('\n}', start));
  return new Map(
    Array.from(block.matchAll(/(--[\w-]+):\s*([^;]+);/g), ([, name, value]) => [name, value.trim()]),
  );
}

const keys = Object.keys(ECG_TOKEN_NAMES) as (keyof EcgTheme)[];

describe('ECG palettes', () => {
  it.each([
    ['light', ':root'],
    ['dark', ':root[data-theme="dark"]'],
  ] as const)('the %s palette repeats tokens.css exactly', (name, selector) => {
    const declared = tokens(selector);
    for (const key of keys) expect(declared.get(ECG_TOKEN_NAMES[key]), key).toBe(ECG_THEMES[name][key]);
    expect([...declared.keys()].filter((token) => token.startsWith('--ecg-')).sort()).toEqual(
      Object.values(ECG_TOKEN_NAMES).sort(),
    );
  });

  it('every colour differs between the light and the dark palette', () => {
    for (const key of keys) expect(ECG_THEMES.light[key], key).not.toBe(ECG_THEMES.dark[key]);
  });

  it('falls back to the constants without a document', () => {
    expect(getEcgTheme('dark', null)).toBe(ECG_THEMES.dark);
  });
});
