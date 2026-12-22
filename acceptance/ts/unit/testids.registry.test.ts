// [CHK-TS-03] Selector contract registry (task T3.6). Expected RED until src/testing/testIds.ts exists.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TEST_ID_PATTERNS, tid } from '../../../src/testing/testIds';

const spec = JSON.parse(readFileSync(join(process.cwd(), 'acceptance/spec/testids.json'), 'utf8')) as {
  groups: { name: string; preserved: boolean; ids: string[] }[];
};

describe('[CHK-TS-03] test-id registry', () => {
  it('[CHK-TS-03] contains every id of the selector contract', () => {
    const registry = new Set<string>(TEST_ID_PATTERNS);
    const missing = spec.groups.flatMap((g) => g.ids).filter((id) => !registry.has(id));
    expect(missing).toEqual([]);
  });
  it('[CHK-TS-03] has no duplicates', () => {
    expect(new Set(TEST_ID_PATTERNS).size).toBe(TEST_ID_PATTERNS.length);
  });
  it('[CHK-TS-03] tid() fills every placeholder and rejects missing params', () => {
    expect(tid('option-{taskId}-{optionId}', { taskId: 't1', optionId: 'DX-001' })).toBe('option-t1-DX-001');
    expect(tid('page-{routeId}', { routeId: 'home' })).toBe('page-home');
    expect(tid('submit-case')).toBe('submit-case');
    expect(() => tid('option-{taskId}-{optionId}', { taskId: 't1' })).toThrow();
  });
});
