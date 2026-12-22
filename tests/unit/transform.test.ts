import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  PX_PER_MM,
  clampViewStart,
  clampZoom,
  computeScale,
  timeToX,
  viewDurationMs,
  voltageToY,
  xToTime,
  yToVoltage,
} from '../../src/ecg/transform';

describe('ECG coordinate transforms', () => {
  it('computes standard scale at 25 mm/s, 10 mm/mV, zoom 1', () => {
    const scale = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 1, pxPerMm: PX_PER_MM });
    expect(scale.pxPerSec).toBe(100);
    expect(scale.pxPerMs).toBeCloseTo(0.1, 12);
    expect(scale.pxPerMv).toBe(40);
    expect(viewDurationMs(1000, scale.pxPerMs)).toBe(10000);
  });

  it('scales exposure with speed, gain and zoom', () => {
    const base = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 1 });
    const fast = computeScale({ speedMmPerSec: 50, gainMmPerMv: 20, zoom: 2 });
    expect(fast.pxPerMs).toBeCloseTo(base.pxPerMs * 4, 12);
    expect(fast.pxPerMv).toBeCloseTo(base.pxPerMv * 4, 12);
    expect(viewDurationMs(1000, fast.pxPerMs)).toBeCloseTo(2500, 9);
  });

  it('roundtrips time and voltage at known points', () => {
    const pxPerMs = 0.1;
    const x = timeToX(2500, 0, 80, pxPerMs);
    expect(x).toBe(330);
    expect(xToTime(x, 0, 80, pxPerMs)).toBe(2500);
    const y = voltageToY(1, 200, 40);
    expect(y).toBe(160);
    expect(yToVoltage(y, 200, 40)).toBe(1);
  });

  it('clamps view start to recording bounds', () => {
    expect(clampViewStart(-50, 1000, 5000)).toBe(0);
    expect(clampViewStart(4500, 1000, 5000)).toBe(4000);
    expect(clampViewStart(1200, 1000, 5000)).toBe(1200);
    expect(clampViewStart(100, 6000, 5000)).toBe(0);
    expect(clampViewStart(Number.NaN, 1000, 5000)).toBe(0);
    expect(clampViewStart(100, 1000, 0)).toBe(0);
  });

  it('clamps zoom to safe range', () => {
    expect(clampZoom(0)).toBe(0.001);
    expect(clampZoom(100)).toBe(16);
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(clampZoom(2)).toBe(2);
  });

  it('rejects non-positive or non-finite scale inputs', () => {
    expect(() => computeScale({ speedMmPerSec: 0, gainMmPerMv: 10, zoom: 1 })).toThrow();
    expect(() => computeScale({ speedMmPerSec: 25, gainMmPerMv: -1, zoom: 1 })).toThrow();
    expect(() => computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: Number.NaN })).toThrow();
    expect(() => timeToX(0, 0, 0, 0)).toThrow();
    expect(() => xToTime(0, 0, 0, -1)).toThrow();
    expect(() => voltageToY(0, 0, 0)).toThrow();
    expect(() => yToVoltage(0, 0, 0)).toThrow();
    expect(() => viewDurationMs(0, 0.1)).toThrow();
  });

  it('property: time<->x and voltage<->y are inverse for arbitrary valid inputs', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 20000, noNaN: true }),
        fc.double({ min: 0, max: 1800000, noNaN: true }),
        fc.double({ min: 0.001, max: 16, noNaN: true }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        fc.double({ min: 0, max: 1000, noNaN: true }),
        fc.double({ min: 0.1, max: 8, noNaN: true }),
        (timeMs, windowStart, zoom, voltage, plotX, pxPerMv) => {
          const scale = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom });
          const x = timeToX(timeMs, windowStart, plotX, scale.pxPerMs);
          expect(xToTime(x, windowStart, plotX, scale.pxPerMs)).toBeCloseTo(timeMs, 6);
          const baseline = 200;
          const y = voltageToY(voltage, baseline, pxPerMv);
          expect(yToVoltage(y, baseline, pxPerMv)).toBeCloseTo(voltage, 10);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('property: measurement delta from pixel differences is invariant under pan/zoom', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 5000, noNaN: true }),
        fc.double({ min: 0.1, max: 8, noNaN: true }),
        fc.double({ min: 0, max: 1000000, noNaN: true }),
        fc.double({ min: 0.001, max: 15, noNaN: true }),
        fc.double({ min: 0, max: 1000, noNaN: true }),
        (t1, zoom, pan, zoom2, plotX) => {
          const s1 = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom });
          const s2 = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: zoom2 });
          const t2 = t1 + 800;
          const dx1 = timeToX(t2, pan, plotX, s1.pxPerMs) - timeToX(t1, pan, plotX, s1.pxPerMs);
          const dx2 = timeToX(t2, pan + 300, plotX, s2.pxPerMs) - timeToX(t1, pan + 300, plotX, s2.pxPerMs);
          expect(dx1 / s1.pxPerMs).toBeCloseTo(800, 6);
          expect(dx2 / s2.pxPerMs).toBeCloseTo(800, 6);
        },
      ),
      { numRuns: 150 },
    );
  });
});
