import { ru } from '../copy/ru';

export type MeasurementTool = 'rr' | 'pr' | 'qrs' | 'qt' | 'amplitude' | 'ruler' | 'marker' | 'pan';

export interface CaliperPoint {
  x: number;
  y: number;
  timeMs: number;
  voltageMv: number;
  lead: string;
  /** Identifier of the clicked cell; disambiguates duplicate leads (lead II detail vs rhythm strip). */
  cellId?: string;
}

export interface MeasurementResult {
  tool: MeasurementTool;
  label: string;
  deltaMs?: number;
  deltaMv?: number;
  heartRateBpm?: number;
  text: string;
}

export function timeDeltaMs(x1: number, x2: number, pxPerMs: number): number {
  if (!Number.isFinite(pxPerMs) || pxPerMs <= 0) throw new Error('pxPerMs must be positive');
  return Math.abs(x2 - x1) / pxPerMs;
}

export function voltageDeltaMv(y1: number, y2: number, pxPerMv: number): number {
  if (!Number.isFinite(pxPerMv) || pxPerMv <= 0) throw new Error('pxPerMv must be positive');
  return Math.abs(y2 - y1) / pxPerMv;
}

export function heartRateFromRr(rrMs: number): number {
  if (!Number.isFinite(rrMs) || rrMs <= 0) return 0;
  return 60000 / rrMs;
}

export function qtcBazett(qtMs: number, rrMs: number): number {
  if (!Number.isFinite(qtMs) || !Number.isFinite(rrMs) || qtMs < 0 || rrMs <= 0) return NaN;
  return qtMs / Math.sqrt(rrMs / 1000);
}

export function qtcFridericia(qtMs: number, rrMs: number): number {
  if (!Number.isFinite(qtMs) || !Number.isFinite(rrMs) || qtMs < 0 || rrMs <= 0) return NaN;
  return qtMs / Math.cbrt(rrMs / 1000);
}

export function qtcFramingham(qtMs: number, rrMs: number): number {
  if (!Number.isFinite(qtMs) || !Number.isFinite(rrMs) || qtMs < 0 || rrMs <= 0) return NaN;
  return qtMs + 154 * (1 - rrMs / 1000);
}

export function qtcHodges(qtMs: number, rrMs: number): number {
  if (!Number.isFinite(qtMs) || !Number.isFinite(rrMs) || qtMs < 0 || rrMs <= 0) return NaN;
  const hr = heartRateFromRr(rrMs);
  return qtMs + 1.75 * (hr - 60);
}

export function computeMeasurement(tool: MeasurementTool, points: CaliperPoint[]): MeasurementResult | null {
  if (points.length < 2 || tool === 'pan' || tool === 'marker') return null;
  const [a, b] = points;
  const label = ru.ecg.toolNames[tool];
  const deltaMs = Math.abs(b.timeMs - a.timeMs);
  const deltaMv = Math.abs(b.voltageMv - a.voltageMv);
  if (tool === 'amplitude') {
    if (a.lead !== b.lead || (a.cellId && b.cellId && a.cellId !== b.cellId))
      return { tool, label, text: ru.ecg.sameLeadError };
    return { tool, label, deltaMv, text: ru.ecg.amplitudeResult(deltaMv) };
  }
  if (tool === 'ruler') return { tool, label, deltaMs, deltaMv, text: ru.ecg.rulerResult(deltaMs, deltaMv) };
  if (tool === 'rr') {
    const heartRateBpm = heartRateFromRr(deltaMs);
    return { tool, label, deltaMs, heartRateBpm, text: ru.ecg.rrResult(deltaMs, heartRateBpm) };
  }
  return { tool, label, deltaMs, text: ru.ecg.intervalResult(label, deltaMs) };
}

export function validateInterval(valueMs: number): boolean {
  return Number.isFinite(valueMs) && valueMs >= 0;
}
