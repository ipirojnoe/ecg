// [CHK-TS-04] Progress v1 -> v2 migration and resilient storage (task T7.1).
// Expected RED until src/education/progressMigration.ts and src/education/progressStorage.ts exist.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CURRENT_PROGRESS_VERSION, migrateProgress } from '../../../src/education/progressMigration';
import {
  PROGRESS_KEY_V1,
  PROGRESS_KEY_V2,
  loadProgress,
  saveProgress,
} from '../../../src/education/progressStorage';

const v1 = JSON.parse(readFileSync(join(process.cwd(), 'acceptance/ts/fixtures/progress-v1.json'), 'utf8'));

class MemoryStorage {
  data = new Map<string, string>();
  failWrites = false;
  getItem(k: string) {
    return this.data.has(k) ? (this.data.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    if (this.failWrites) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    this.data.set(k, v);
  }
}

describe('[CHK-TS-04] migrateProgress', () => {
  it('[CHK-TS-04] current version is 2', () => {
    expect(CURRENT_PROGRESS_VERSION).toBe(2);
  });
  it('[CHK-TS-04] v1 data is preserved field by field', () => {
    const res = migrateProgress(structuredClone(v1));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const p = res.progress;
    expect(p.version).toBe(2);
    expect(res.migratedFrom).toBe(1);
    expect(p.xp).toBe(v1.xp);
    expect(p.streak).toEqual(v1.streak);
    expect(p.completedModules).toEqual(v1.completedModules);
    expect(p.moduleQuizzes).toEqual(v1.moduleQuizzes);
    expect(p.cases).toEqual(v1.cases);
    expect(p.taskStats).toEqual(v1.taskStats);
    expect(p.mastery).toEqual(v1.mastery);
    expect(p.review).toEqual(v1.review);
    expect(p.daily).toEqual(v1.daily);
    expect(p.achievements).toEqual(v1.achievements);
    expect(p.datasetsPracticed).toEqual(v1.datasetsPracticed);
    expect(p.sessions).toEqual(v1.sessions);
    expect(p.settings.theme).toBe('dark');
    expect(p.settings.defaultSpeed).toBe(50);
    expect(p.settings.defaultGain).toBe(20);
    expect(p.settings.reduceMotion).toBe(true);
    expect(p.settings.screenCalibrationPxPerMm).toBe(3.78);
  });
  it('[CHK-TS-04] new v2 settings get documented defaults', () => {
    const res = migrateProgress(structuredClone(v1));
    if (!res.ok) throw new Error(res.error);
    expect(res.progress.settings.interpretationMode).toBe('stepwise');
    expect(res.progress.settings.dailyGoal).toBe(3);
  });
  it('[CHK-TS-04] migrating v2 is idempotent', () => {
    const once = migrateProgress(structuredClone(v1));
    if (!once.ok) throw new Error(once.error);
    const twice = migrateProgress(structuredClone(once.progress));
    expect(twice.ok).toBe(true);
    if (twice.ok) {
      expect(twice.progress).toEqual(once.progress);
      expect(twice.migratedFrom).toBe(2);
    }
  });
  it('[CHK-TS-04] rejects unsafe or invalid input', () => {
    expect(migrateProgress(JSON.parse('{"version":1,"__proto__":{"x":1}}')).ok).toBe(false);
    expect(migrateProgress({ ...v1, version: 99 }).ok).toBe(false);
    expect(migrateProgress({ ...v1, unknownKey: 1 }).ok).toBe(false);
    expect(migrateProgress(null).ok).toBe(false);
    expect(migrateProgress('[]').ok).toBe(false);
  });
});

describe('[CHK-TS-04] storage', () => {
  it('[CHK-TS-04] v1 key is migrated once into v2 key and kept as backup', () => {
    const s = new MemoryStorage();
    s.setItem(PROGRESS_KEY_V1, JSON.stringify(v1));
    const loaded = loadProgress(s);
    expect(loaded.progress.xp).toBe(v1.xp);
    expect(s.getItem(PROGRESS_KEY_V2)).not.toBeNull();
    expect(s.getItem(PROGRESS_KEY_V1)).toBe(JSON.stringify(v1));
    expect(loaded.warnings).toEqual([]);
  });
  it('[CHK-TS-04] corrupt storage falls back to defaults with a warning, without throwing', () => {
    const s = new MemoryStorage();
    s.setItem(PROGRESS_KEY_V2, '{not json');
    const loaded = loadProgress(s);
    expect(loaded.progress.xp).toBe(0);
    expect(loaded.warnings.length).toBeGreaterThan(0);
  });
  it('[CHK-TS-04] failing writes are reported, not thrown', () => {
    const s = new MemoryStorage();
    s.failWrites = true;
    const loaded = loadProgress(s);
    const result = saveProgress(s, loaded.progress);
    expect(result.ok).toBe(false);
  });
});
