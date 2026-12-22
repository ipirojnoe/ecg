import { ru } from '../../copy/ru';
import type { EcgLayout, PlotCell } from '../layout';
import type { EcgTheme } from '../theme';
import { CANVAS_FONT_FAMILY } from './text';

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  cell: PlotCell,
  gridPxPerMm: number,
  theme: EcgTheme,
  lineScale = 1,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x, cell.y, cell.width, cell.height);
  ctx.clip();
  ctx.lineWidth = lineScale;
  const resolvable = 2 * lineScale;
  const drawLines = (step: number, majorEvery: number) => {
    for (let k = 0; k * step <= cell.width + 0.001; k++) {
      const x = cell.x + k * step;
      ctx.strokeStyle = majorEvery > 0 && k % majorEvery === 0 ? theme.gridMajor : theme.gridMinor;
      ctx.beginPath();
      ctx.moveTo(x, cell.y);
      ctx.lineTo(x, cell.y + cell.height);
      ctx.stroke();
    }
    for (let k = 0; k * step <= cell.height + 0.001; k++) {
      const y = cell.y + k * step;
      ctx.strokeStyle = majorEvery > 0 && k % majorEvery === 0 ? theme.gridMajor : theme.gridMinor;
      ctx.beginPath();
      ctx.moveTo(cell.x, y);
      ctx.lineTo(cell.x + cell.width, y);
      ctx.stroke();
    }
  };
  // Never clamp physical grid spacing. Draw 1-mm lines only when resolvable (>= 2 px); otherwise
  // draw only 5-mm lines at their exact physical spacing if they are resolvable, else skip grid.
  if (gridPxPerMm >= resolvable) {
    drawLines(gridPxPerMm, 5);
  } else if (gridPxPerMm * 5 >= resolvable) {
    drawLines(gridPxPerMm * 5, 0);
  }
  ctx.restore();
}

export function drawCalibration(ctx: CanvasRenderingContext2D, layout: EcgLayout, theme: EcgTheme): boolean {
  const cal = layout.calibration;
  if (!cal.fits || cal.width < 2 || cal.height < 2) return false;
  const x0 = cal.x;
  const yBase = cal.baselineY;
  const yTop = yBase - cal.height;
  ctx.save();
  ctx.strokeStyle = theme.trace;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x0, yBase);
  ctx.lineTo(x0 + 2, yBase);
  ctx.lineTo(x0 + 2, yTop);
  ctx.lineTo(x0 + 2 + cal.width, yTop);
  ctx.lineTo(x0 + 2 + cal.width, yBase);
  ctx.lineTo(x0 + cal.width + 6, yBase);
  ctx.stroke();
  ctx.fillStyle = theme.label;
  ctx.font = `10px ${CANVAS_FONT_FAMILY}`;
  // The labels stay left of the traces on a narrow canvas.
  const xLabel = Math.max(2, Math.min(x0, layout.plotX - 28));
  ctx.fillText(ru.ecg.pulseHeight, xLabel, Math.max(12, yTop - 4));
  ctx.fillText(ru.ecg.pulseWidth, xLabel, Math.min(layout.height - 4, yBase + 12));
  ctx.restore();
  return true;
}
