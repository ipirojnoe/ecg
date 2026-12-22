export const PX_PER_MM = 4;
export const SPEEDS_MM_PER_SEC = [25, 50] as const;
export const GAINS_MM_PER_MV = [5, 10, 20] as const;
export type Speed = (typeof SPEEDS_MM_PER_SEC)[number];
export type Gain = (typeof GAINS_MM_PER_MV)[number];

export interface ScaleInput {
  speedMmPerSec: number;
  gainMmPerMv: number;
  zoom: number;
  pxPerMm?: number;
}

export interface Scale {
  /** Horizontal calibration in CSS px per millisecond. */
  pxPerMs: number;
  /** Vertical calibration in CSS px per millivolt. */
  pxPerMv: number;
  pxPerSec: number;
  pxPerMm: number;
}

function assertPositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a finite positive number`);
}

export function computeScale(input: ScaleInput): Scale {
  const pxPerMm = input.pxPerMm ?? PX_PER_MM;
  assertPositive(pxPerMm, 'pxPerMm');
  assertPositive(input.speedMmPerSec, 'speedMmPerSec');
  assertPositive(input.gainMmPerMv, 'gainMmPerMv');
  assertPositive(input.zoom, 'zoom');
  const pxPerSec = pxPerMm * input.speedMmPerSec * input.zoom;
  return {
    pxPerMs: pxPerSec / 1000,
    pxPerMv: pxPerMm * input.gainMmPerMv * input.zoom,
    pxPerSec,
    pxPerMm,
  };
}

export function timeToX(timeMs: number, windowStartMs: number, plotX: number, pxPerMs: number): number {
  assertPositive(pxPerMs, 'pxPerMs');
  return plotX + (timeMs - windowStartMs) * pxPerMs;
}

export function xToTime(x: number, windowStartMs: number, plotX: number, pxPerMs: number): number {
  assertPositive(pxPerMs, 'pxPerMs');
  return windowStartMs + (x - plotX) / pxPerMs;
}

export function voltageToY(voltageMv: number, baselineY: number, pxPerMv: number): number {
  assertPositive(pxPerMv, 'pxPerMv');
  return baselineY - voltageMv * pxPerMv;
}

export function yToVoltage(y: number, baselineY: number, pxPerMv: number): number {
  assertPositive(pxPerMv, 'pxPerMv');
  return (baselineY - y) / pxPerMv;
}

export function viewDurationMs(plotWidth: number, pxPerMs: number): number {
  assertPositive(plotWidth, 'plotWidth');
  assertPositive(pxPerMs, 'pxPerMs');
  return plotWidth / pxPerMs;
}

export function clampViewStart(startMs: number, durationMs: number, totalDurationMs: number): number {
  if (!Number.isFinite(startMs) || !Number.isFinite(durationMs) || totalDurationMs <= 0) return 0;
  if (durationMs >= totalDurationMs) return 0;
  return Math.min(Math.max(0, startMs), totalDurationMs - durationMs);
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(16, Math.max(0.001, zoom));
}
