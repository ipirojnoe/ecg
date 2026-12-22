import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../../vitest.config';

// Vitest matches the per-module threshold keys with picomatch against the path relative to the root.
const picomatch = createRequire(import.meta.url)('picomatch') as (glob: string) => (path: string) => boolean;

const ROOT = join(__dirname, '..', '..');
const STRICT = { lines: 80, functions: 80, branches: 75, statements: 80 };

type Thresholds = Record<string, unknown>;

function thresholds(): Thresholds {
  return (config.test?.coverage as { thresholds?: Thresholds } | undefined)?.thresholds ?? {};
}

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : [
          relative(ROOT, join(ROOT, dir, entry.name))
            .split('\\')
            .join('/'),
        ],
  );
}

function strictKeysFor(file: string): string[] {
  return Object.entries(thresholds())
    .filter(([key, value]) => typeof value === 'object' && value !== null && picomatch(key)(file))
    .filter(([, value]) =>
      Object.entries(STRICT).every(
        ([metric, min]) => ((value as Record<string, number>)[metric] ?? 0) >= min,
      ),
    )
    .map(([key]) => key);
}

describe('coverage thresholds of the progress modules', () => {
  const progressFiles = files('src/education').filter(
    (f) => /^src\/education\/progress[^/]*\.ts$/.test(f) || f.startsWith('src/education/progress/'),
  );

  it('finds the progress modules named by the architecture rules', () => {
    for (const name of ['progressMigration.ts', 'progressSave.ts', 'progressStorage.ts'])
      expect(progressFiles).toContain(`src/education/${name}`);
    expect(progressFiles.some((f) => f.startsWith('src/education/progress/'))).toBe(true);
  });

  it.each(['progressMigration.ts', 'progressSave.ts', 'progressStorage.ts'])(
    'src/education/%s gets the 80/80/75/80 threshold',
    (name) => {
      expect(strictKeysFor(`src/education/${name}`)).not.toEqual([]);
    },
  );

  it('every progress module gets the 80/80/75/80 threshold', () => {
    expect(progressFiles.filter((f) => f.endsWith('.ts') && strictKeysFor(f).length === 0)).toEqual([]);
  });

  it('every per-module threshold key matches at least one source file', () => {
    const all = files('src');
    const dead = Object.entries(thresholds())
      .filter(([, value]) => typeof value === 'object' && value !== null)
      .map(([key]) => key)
      .filter((key) => !all.some((f) => picomatch(key)(f)));
    expect(dead).toEqual([]);
  });
});
