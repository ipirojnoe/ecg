import { ru } from '../../copy/ru';
import { cellXToTime, cellYToVoltage, findCellAt, type EcgLayout, type PlotCell } from '../layout';
import { computeMeasurement } from '../measurements';
import { drawAnnotations } from './annotations';
import { drawCaliper, drawMarkers } from './calipers';
import { CANVAS_FONT_FAMILY, isNarrow } from './text';
import { drawCalibration, drawGrid } from './grid';
import { drawCursor, drawLeadHighlight } from './highlights';
import { drawCellLabel, drawSignalTrace } from './traces';
import type { CaliperState, RenderInput, RenderSummary } from './types';

export { CANVAS_FONT_FAMILY } from './text';
export type { CaliperState, CursorState, RenderInput, RenderSummary, UserMarker } from './types';

export function renderEcg(input: RenderInput): RenderSummary {
  const { ctx, layout, signal, annotations, showAnnotations, markers, caliper, theme } = input;
  const summary: RenderSummary = {
    leadsDrawn: [],
    signalPointsDrawn: 0,
    annotationMarkersDrawn: 0,
    rhythmSegmentsDrawn: 0,
    markersDrawn: 0,
    calibrationPulseDrawn: false,
    cellsDrawn: 0,
  };
  ctx.save();
  ctx.clearRect(0, 0, layout.width, layout.height);
  ctx.fillStyle = theme.paper;
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.fillStyle = theme.label;
  ctx.font = `11px ${CANVAS_FONT_FAMILY}`;
  const header = isNarrow(layout) ? ru.ecg.canvasHeaderShort : ru.ecg.canvasHeader;
  ctx.fillText(header(input.speedMmPerSec, input.gainMmPerMv, input.zoom), layout.plotX, 15);

  summary.calibrationPulseDrawn = drawCalibration(ctx, layout, theme);
  for (const cell of layout.cells) {
    drawGrid(ctx, cell, input.gridPxPerMm, theme, input.lineScale);
    ctx.strokeStyle = theme.gridMajor;
    ctx.lineWidth = 1;
    ctx.strokeRect(cell.x + 0.5, cell.y + 0.5, cell.width - 1, cell.height - 1);
    if (input.highlightLead === cell.lead) drawLeadHighlight(ctx, cell, theme);
    drawCellLabel(ctx, cell, theme);
    const trace = drawSignalTrace(ctx, cell, layout, signal, theme, input.lineScale);
    if (trace.drawn) {
      summary.leadsDrawn.push(cell.lead);
      summary.signalPointsDrawn += trace.points;
    }
    if (showAnnotations && annotations && annotations.available) {
      const annRes = drawAnnotations(ctx, cell, layout, annotations, theme);
      summary.annotationMarkersDrawn += annRes.markers;
      summary.rhythmSegmentsDrawn += annRes.segments;
    }
    summary.markersDrawn += drawMarkers(ctx, cell, layout, markers, theme);
    summary.cellsDrawn += 1;
  }
  drawCaliper(ctx, layout, caliper, theme);
  if (input.cursor) drawCursor(ctx, layout, input.cursor, theme);
  ctx.restore();
  return summary;
}

export function computeClickPoint(
  layout: EcgLayout,
  x: number,
  y: number,
): { cell: PlotCell; timeMs: number; voltageMv: number } | null {
  const cell = findCellAt(layout, x, y);
  if (!cell) return null;
  return {
    cell,
    timeMs: cellXToTime(cell, x, layout.pxPerMs),
    voltageMv: cellYToVoltage(cell, y, layout.pxPerMv),
  };
}

export function recomputeCaliperResult(caliper: CaliperState | null, layout: EcgLayout): CaliperState | null {
  if (!caliper) return null;
  if (caliper.points.length < 2) return caliper;
  void layout;
  return { ...caliper, result: computeMeasurement(caliper.tool, caliper.points) };
}
