import { CANVAS_WIDTH, computeLayout, sheetFrame, type EcgLayout } from '../layout';
import { PX_PER_MM, computeScale } from '../transform';
import type { ViewerState } from './useViewerState';

export interface ViewGeometry {
  layout: EcgLayout;
  /** CSS pixels on the screen per pixel of the layout: the screen calibration of the physical mode. */
  cssScale: number;
  gridPxPerMm: number;
  fitWidth: boolean;
  /** One millimetre of the grid is one millimetre of the screen (only after the screen calibration). */
  physicalMm: boolean;
}

/** Difference between the grid and the calibrated millimetre that still counts as physical size. */
const MM_TOLERANCE = 0.01;

/**
 * Until the user chooses the width: a sheet that is wider than its place is drawn smaller, so every lead is on the
 * screen at once. A calibrated screen keeps the physical size, except on a phone (D-09).
 */
function fitsByDefault(containerWidth: number, calibrated: number | null, phone: boolean): boolean {
  return phone || (calibrated === null && containerWidth < CANVAS_WIDTH);
}

export function viewGeometry(args: {
  state: Pick<ViewerState, 'speed' | 'gain' | 'zoom' | 'lead' | 'viewStartMs' | 'durationMs' | 'fitWidth'>;
  recordLeads: string[];
  displayOffsetsByIndex?: number[];
  /** Width of the place for the canvas; 0 while it is not measured. */
  containerWidth: number;
  calibrationPxPerMm: number | null;
  phone: boolean;
}): ViewGeometry {
  const { state, containerWidth, calibrationPxPerMm: calibrated } = args;
  const physicalScale = calibrated ? calibrated / PX_PER_MM : 1;
  const fit = containerWidth > 0 && (state.fitWidth ?? fitsByDefault(containerWidth, calibrated, args.phone));
  const canvasWidth = fit ? containerWidth : CANVAS_WIDTH;
  const { pxPerMm } = sheetFrame(canvasWidth);
  const cssScale = fit ? 1 : physicalScale;
  const gridPxPerMm = pxPerMm * state.zoom;
  return {
    fitWidth: fit,
    layout: computeLayout({
      recordLeads: args.recordLeads,
      selectedLead: state.lead,
      scale: computeScale({ speedMmPerSec: state.speed, gainMmPerMv: state.gain, zoom: state.zoom, pxPerMm }),
      viewStartMs: state.viewStartMs,
      durationMs: state.durationMs,
      displayOffsetsByIndex: args.displayOffsetsByIndex,
      canvasWidth,
    }),
    cssScale,
    gridPxPerMm,
    physicalMm:
      calibrated !== null && Math.abs(gridPxPerMm * cssScale - calibrated) <= calibrated * MM_TOLERANCE,
  };
}
