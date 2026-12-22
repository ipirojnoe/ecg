import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  computeMeasurement,
  heartRateFromRr,
  qtcBazett,
  qtcFramingham,
  qtcFridericia,
  qtcHodges,
  timeDeltaMs,
  validateInterval,
  voltageDeltaMv,
  type CaliperPoint,
} from '../../src/ecg/measurements';

const pt = (over: Partial<CaliperPoint> = {}): CaliperPoint => ({
  x: 100,
  y: 100,
  timeMs: 1000,
  voltageMv: 0,
  lead: 'II',
  ...over,
});

describe('ECG measurements', () => {
  it('computes time and voltage deltas from pixels', () => {
    expect(timeDeltaMs(100, 180, 0.1)).toBeCloseTo(800, 6);
    expect(timeDeltaMs(180, 100, 0.1)).toBeCloseTo(800, 6);
    expect(voltageDeltaMv(200, 160, 40)).toBeCloseTo(1, 6);
    expect(() => timeDeltaMs(0, 1, 0)).toThrow();
    expect(() => voltageDeltaMv(0, 1, -1)).toThrow();
  });

  it('computes heart rate from RR', () => {
    expect(heartRateFromRr(800)).toBeCloseTo(75, 6);
    expect(heartRateFromRr(600)).toBeCloseTo(100, 6);
    expect(heartRateFromRr(0)).toBe(0);
    expect(heartRateFromRr(-5)).toBe(0);
    expect(heartRateFromRr(Number.NaN)).toBe(0);
  });

  it('computes QTc formulas and guards invalid inputs', () => {
    const qt = 400;
    const rr = 1000;
    expect(qtcBazett(qt, rr)).toBeCloseTo(400, 6);
    expect(qtcFridericia(qt, rr)).toBeCloseTo(400, 6);
    expect(qtcFramingham(qt, rr)).toBeCloseTo(400, 6);
    expect(qtcHodges(qt, rr)).toBeCloseTo(400, 6);
    expect(qtcBazett(400, 500)).toBeCloseTo(400 / Math.sqrt(0.5), 6);
    expect(qtcFridericia(400, 500)).toBeCloseTo(400 / Math.cbrt(0.5), 6);
    expect(qtcFramingham(400, 500)).toBeCloseTo(400 + 154 * 0.5, 6);
    expect(qtcHodges(400, 750)).toBeCloseTo(400 + 1.75 * (80 - 60), 6);
    expect(Number.isNaN(qtcBazett(400, 0))).toBe(true);
    expect(Number.isNaN(qtcBazett(-1, 800))).toBe(true);
    expect(Number.isNaN(qtcBazett(Number.NaN, 800))).toBe(true);
    expect(Number.isNaN(qtcFridericia(400, 0))).toBe(true);
    expect(Number.isNaN(qtcFramingham(400, -1))).toBe(true);
    expect(Number.isNaN(qtcHodges(400, 0))).toBe(true);
  });

  it('computes interval calipers and RR heart rate', () => {
    const rr = computeMeasurement('rr', [pt({ timeMs: 1000 }), pt({ timeMs: 1800 })]);
    expect(rr?.deltaMs).toBeCloseTo(800, 6);
    expect(rr?.heartRateBpm).toBeCloseTo(75, 6);
    expect(rr?.text).toContain('RR');
    expect(rr?.text).toContain('75,0\u00a0уд/мин');
    for (const tool of ['pr', 'qrs', 'qt'] as const) {
      const res = computeMeasurement(tool, [pt({ timeMs: 1000 }), pt({ timeMs: 1120 })]);
      expect(res?.deltaMs).toBeCloseTo(120, 6);
      expect(res?.text).toContain(`120\u00a0мс`);
    }
    expect(computeMeasurement('rr', [pt()])).toBeNull();
    expect(computeMeasurement('marker', [pt(), pt()])).toBeNull();
  });

  it('computes amplitude and ruler measurements; rejects mixed leads for amplitude', () => {
    const amp = computeMeasurement('amplitude', [pt({ voltageMv: 1.2 }), pt({ voltageMv: -0.4 })]);
    expect(amp?.deltaMv).toBeCloseTo(1.6, 6);
    expect(amp?.text).toContain('1,60\u00a0мВ');
    const mixed = computeMeasurement('amplitude', [pt({ lead: 'II' }), pt({ lead: 'V1' })]);
    expect(mixed?.deltaMs).toBeUndefined();
    expect(mixed?.text).toContain('Ошибка');
    const ruler = computeMeasurement('ruler', [
      pt({ x: 100, y: 100, timeMs: 1000, voltageMv: 0 }),
      pt({ x: 180, y: 60, timeMs: 1800, voltageMv: 1 }),
    ]);
    expect(ruler?.deltaMs).toBeCloseTo(800, 6);
    expect(ruler?.deltaMv).toBeCloseTo(1, 6);
  });

  it('property: measurement depends on physical time/voltage and is independent of display pan/zoom coordinates', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.1, max: 10, noNaN: true }),
        fc.double({ min: 100, max: 20000, noNaN: true }),
        fc.double({ min: 0, max: 5, noNaN: true }),
        fc.double({ min: 0, max: 1000, noNaN: true }),
        (zoom1, t1, v1, pan) => {
          const dt = 120;
          const dv = 0.5;
          const a1 = pt({ x: pan * zoom1, y: 100 - v1 * 40 * zoom1, timeMs: t1, voltageMv: v1 });
          const b1 = pt({
            x: (pan + dt) * zoom1,
            y: 100 - (v1 + dv) * 40 * zoom1,
            timeMs: t1 + dt,
            voltageMv: v1 + dv,
          });
          const zoom2 = zoom1 * 1.5;
          const a2 = pt({ x: (pan + 300) * zoom2, y: 100 - v1 * 40 * zoom2, timeMs: t1, voltageMv: v1 });
          const b2 = pt({
            x: (pan + 300 + dt) * zoom2,
            y: 100 - (v1 + dv) * 40 * zoom2,
            timeMs: t1 + dt,
            voltageMv: v1 + dv,
          });
          const r1 = computeMeasurement('ruler', [a1, b1]);
          const r2 = computeMeasurement('ruler', [a2, b2]);
          expect(r1?.deltaMs).toBeCloseTo(dt, 9);
          expect(r2?.deltaMs).toBeCloseTo(dt, 9);
          expect(r1?.deltaMv).toBeCloseTo(dv, 9);
          expect(r2?.deltaMv).toBeCloseTo(dv, 9);
          expect(r1?.deltaMs).toBeGreaterThanOrEqual(0);
          expect(r1?.deltaMv).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('validates intervals as finite and non-negative', () => {
    expect(validateInterval(0)).toBe(true);
    expect(validateInterval(100.5)).toBe(true);
    expect(validateInterval(-1)).toBe(false);
    expect(validateInterval(Number.NaN)).toBe(false);
    expect(validateInterval(Number.POSITIVE_INFINITY)).toBe(false);
  });
});
