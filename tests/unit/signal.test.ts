import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { decodeSignal, decimateMinMax, signalSampleToTimeMs, visibleSampleRange } from '../../src/ecg/signal';
import { RecordSchema, type EcgRecord } from '../../src/medical/schemas';

const ROOT = process.cwd();

function loadRecord(ecgId: string): { meta: EcgRecord; buffer: ArrayBuffer } {
  const meta = RecordSchema.parse(
    JSON.parse(readFileSync(join(ROOT, 'public/data/ecg/records', `${ecgId}.json`), 'utf8')),
  );
  const bin = readFileSync(join(ROOT, 'public/data/ecg', meta.signal.file));
  return { meta, buffer: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) };
}

describe('ECG signal decoding and reference data', () => {
  it('decodes a real PTB-XL 12-lead signal with calibration and finite values', () => {
    const { meta, buffer } = loadRecord('ptbxl-3');
    const decoded = decodeSignal(buffer, meta);
    // PTB-XL is published from the original 500 Hz records (T1.5, decision D-10): 10 s = 5000 samples.
    expect(decoded.nSamples).toBe(5000);
    expect(decoded.leads).toHaveLength(12);
    expect(decoded.sampleRateHz).toBe(500);
    expect(decoded.physicalByLead.every((arr) => arr.length === 5000)).toBe(true);
    for (const arr of decoded.physicalByLead) {
      expect(Array.from(arr).every(Number.isFinite)).toBe(true);
      expect(Math.max(...arr)).toBeGreaterThan(-20);
    }
    // First sample of lead I = (raw - baseline) / gain, matching independent source metadata.
    const raw0 = new DataView(buffer).getInt16(0, true);
    expect(decoded.physicalByLead[0][0]).toBeCloseTo(
      (raw0 - meta.calibration.baseline[0]) / meta.calibration.gain_per_mv[0],
      10,
    );
  });

  it('decodes real 500 Hz LUDB, 250 Hz VFDB/QTDB and 360 Hz MIT-BIH records', () => {
    for (const [id, fs, nLeads] of [
      ['ludb-1', 500, 12],
      ['vfdb-426', 250, 2],
      ['qtdb-sel100', 250, 2],
      ['mitbih-200', 360, 2],
      ['chapman-JS00013', 500, 12],
    ] as const) {
      const { meta, buffer } = loadRecord(id);
      const decoded = decodeSignal(buffer, meta);
      expect(decoded.sampleRateHz).toBe(fs);
      expect(decoded.leads).toHaveLength(nLeads);
      expect(decoded.nSamples).toBe(meta.n_samples);
      expect(decoded.physicalByLead[0].length).toBe(meta.n_samples);
      expect(Number.isFinite(decoded.physicalByLead[0][0])).toBe(true);
    }
  });

  it('rejects malformed buffers and calibrations', () => {
    const { meta, buffer } = loadRecord('ptbxl-3');
    expect(() => decodeSignal(buffer.slice(0, 10), meta)).toThrow();
    const badGain = structuredClone(meta);
    badGain.calibration.gain_per_mv[0] = 0;
    expect(() => decodeSignal(buffer, badGain)).toThrow();
    const badLeads = structuredClone(meta);
    badLeads.leads = badLeads.leads.slice(1);
    expect(() => decodeSignal(buffer, badLeads)).toThrow();
  });

  it('decodes all 175 published ECGs with matching checksum shape and no NaN/Infinity', async () => {
    const index = JSON.parse(readFileSync(join(ROOT, 'public/data/ecg/index.json'), 'utf8'));
    expect(index.records).toHaveLength(175);
    for (const entry of index.records) {
      const { meta, buffer } = loadRecord(entry.ecg_id);
      expect(buffer.byteLength).toBe(meta.n_samples * meta.n_leads * 2);
      const decoded = decodeSignal(buffer, meta);
      expect(decoded.leads).toEqual(meta.leads);
      expect(decoded.physicalByLead.every((arr) => arr.every(Number.isFinite))).toBe(true);
      if (meta.n_leads === 12) expect(decoded.nSamples).toBeGreaterThan(0);
    }
    // Decodes every published binary (175 records, about 39 MiB): ~2 s locally, more when other suites run in parallel.
  }, 30_000);

  it('decimation preserves extremes and handles empty range', () => {
    const samples = new Float64Array([0, 1, -2, 3, -4, 5, 2, 1]);
    const env = decimateMinMax(samples, 0, 8, 4);
    expect(Math.min(...env.mins)).toBe(-4);
    expect(Math.max(...env.maxs)).toBe(5);
    expect(env.mins.length).toBe(4);
    const empty = decimateMinMax(samples, 5, 5, 3);
    expect(empty.mins.every((v) => v === 0)).toBe(true);
    expect(() => decimateMinMax(samples, 0, 8, 0)).toThrow();
  });

  it('property: decimation min/max envelope contains every sample value in its column', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -5, max: 5, noNaN: true }), { minLength: 1, maxLength: 200 }),
        fc.integer({ min: 1, max: 30 }),
        (values, columns) => {
          const arr = new Float64Array(values);
          const env = decimateMinMax(arr, 0, arr.length, columns);
          const cIdx = Math.min(
            columns - 1,
            Math.floor(arr.length / 2 / Math.max(1, Math.floor(arr.length / columns))),
          );
          const a = Math.floor((cIdx * arr.length) / columns);
          const b = Math.max(a + 1, Math.floor(((cIdx + 1) * arr.length) / columns));
          for (let i = a; i < b && i < arr.length; i++) {
            expect(arr[i]).toBeGreaterThanOrEqual(env.mins[cIdx] - 1e-12);
            expect(arr[i]).toBeLessThanOrEqual(env.maxs[cIdx] + 1e-12);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('maps time windows to visible sample ranges', () => {
    expect(visibleSampleRange(0, 1000, 500, 5000)).toEqual({ start: 0, end: 500 });
    expect(visibleSampleRange(1000, 2000, 500, 5000)).toEqual({ start: 500, end: 1000 });
    expect(visibleSampleRange(-100, 100000, 250, 225000)).toEqual({ start: 0, end: 25000 });
    expect(visibleSampleRange(-100, 900000, 250, 225000)).toEqual({ start: 0, end: 225000 });
    expect(signalSampleToTimeMs(250, 500)).toBe(500);
  });
});
