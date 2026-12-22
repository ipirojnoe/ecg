import type { EcgEvidence } from '../evidence';
import {
  isTimeVisibleInCell,
  resolveRecordLead,
  timeToCellX,
  voltageToCellY,
  type EcgLayout,
  type PlotCell,
} from '../layout';
import type { EcgTheme } from '../theme';
import type { CursorState } from './types';

export interface HighlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One rectangle per place where the whole interval is on the screen: exactly the interval, exactly the lead. */
export function evidenceRects(
  layout: EcgLayout,
  { lead, startMs, endMs }: Pick<EcgEvidence, 'lead' | 'startMs' | 'endMs'>,
): HighlightRect[] {
  return layout.cells
    .filter(
      (cell) =>
        resolveRecordLead([cell.lead], lead) !== null &&
        isTimeVisibleInCell(cell, startMs) &&
        isTimeVisibleInCell(cell, endMs),
    )
    .map((cell) => ({
      x: timeToCellX(cell, startMs, layout.pxPerMs),
      y: cell.y,
      width: (endMs - startMs) * layout.pxPerMs,
      height: cell.height,
    }));
}

const HIGHLIGHT_FILL_ALPHA = 0.05;

/** Frame and tint of the lead recommended for the measurement task. */
export function drawLeadHighlight(ctx: CanvasRenderingContext2D, cell: PlotCell, theme: EcgTheme): void {
  ctx.save();
  ctx.fillStyle = theme.highlight;
  ctx.globalAlpha = HIGHLIGHT_FILL_ALPHA;
  ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = theme.highlight;
  ctx.lineWidth = 2;
  ctx.strokeRect(cell.x + 1, cell.y + 1, cell.width - 2, cell.height - 2);
  ctx.restore();
}

/** Keyboard cursor: a vertical line through the cell and a ring on the trace. */
export function drawCursor(
  ctx: CanvasRenderingContext2D,
  layout: EcgLayout,
  cursor: CursorState,
  theme: EcgTheme,
): void {
  const cell = layout.cells.find((c) => c.id === cursor.cellId);
  if (!cell || !isTimeVisibleInCell(cell, cursor.timeMs)) return;
  const x = timeToCellX(cell, cursor.timeMs, layout.pxPerMs);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x, cell.y, cell.width, cell.height);
  ctx.clip();
  ctx.strokeStyle = theme.caliperAlt;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, cell.y);
  ctx.lineTo(x, cell.y + cell.height);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, voltageToCellY(cell, cursor.voltageMv, layout.pxPerMv), 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
