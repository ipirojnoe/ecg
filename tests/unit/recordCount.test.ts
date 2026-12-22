import { describe, expect, it } from 'vitest';
import { uniqueEcgCount } from '../../src/components/recordCount';

describe('uniqueEcgCount', () => {
  it('counts distinct ECG ids, not cases', () => {
    expect(uniqueEcgCount([{ ecg_id: 'a' }, { ecg_id: 'b' }, { ecg_id: 'a' }])).toBe(2);
    expect(uniqueEcgCount([])).toBe(0);
  });
});
