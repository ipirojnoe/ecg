import { isTimeVisibleInCell, timeToCellX, voltageToCellY, type EcgLayout, type PlotCell } from '../layout';
import type { CaliperPoint } from '../measurements';
import type { EcgTheme } from '../theme';
import { CANVAS_FONT_FAMILY } from './text';
import type { CaliperState, UserMarker } from './types';

export function drawMarkers(
  ctx: CanvasRenderingContext2D,
  cell: PlotCell,
  layout: EcgLayout,
  markers: UserMarker[],
  theme: EcgTheme,
): number {
  let drawn = 0;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x, cell.y, cell.width, cell.height);
  ctx.clip();
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    const sameCell = m.cellId ? m.cellId === cell.id : m.lead === cell.lead;
    if (!sameCell || !isTimeVisibleInCell(cell, m.timeMs)) continue;
    const x = cell.x + (m.timeMs - cell.timeStartMs) * layout.pxPerMs;
    const y = voltageToCellY(cell, m.voltageMv, layout.pxPerMv);
    ctx.strokeStyle = theme.caliperAlt;
    ctx.fillStyle = theme.caliperAlt;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x, cell.y);
    ctx.lineTo(x, cell.y + cell.height);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x, y - 6);
    ctx.lineTo(x + 5, y);
    ctx.lineTo(x, y + 6);
    ctx.lineTo(x - 5, y);
    ctx.closePath();
    ctx.fill();
    ctx.font = `10px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(String(i + 1), x + 6, Math.max(cell.y + 12, y - 6));
    drawn += 1;
  }
  ctx.restore();
  return drawn;
}

export function findCellForPoint(layout: EcgLayout, point: CaliperPoint): PlotCell | null {
  if (point.cellId) {
    const byId = layout.cells.find((c) => c.id === point.cellId);
    if (byId) return byId;
  }
  return (
    layout.cells.find((c) => c.lead === point.lead && isTimeVisibleInCell(c, point.timeMs)) ??
    layout.cells.find((c) => c.lead === point.lead) ??
    null
  );
}

export function drawCaliper(
  ctx: CanvasRenderingContext2D,
  layout: EcgLayout,
  caliper: CaliperState | null,
  theme: EcgTheme,
): void {
  if (!caliper || caliper.points.length === 0) return;
  const mapped = caliper.points.map((pt) => {
    const cell = findCellForPoint(layout, pt);
    if (!cell) return null;
    return {
      x: timeToCellX(cell, pt.timeMs, layout.pxPerMs),
      y: voltageToCellY(cell, pt.voltageMv, layout.pxPerMv),
      cell,
    };
  });
  ctx.save();
  for (const p of mapped) {
    if (!p) continue;
    // Clip each caliper point to its own cell so overlays never bleed into neighboring panels.
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.cell.x, p.cell.y, p.cell.width, p.cell.height);
    ctx.clip();
    ctx.fillStyle = theme.caliper;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (mapped.length === 2 && mapped[0] && mapped[1]) {
    const a = mapped[0];
    const b = mapped[1];
    // A point may be out of the window or in another cell: the lines are drawn only inside the cells of the points.
    for (const cell of a.cell === b.cell ? [a.cell] : [a.cell, b.cell]) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cell.x, cell.y, cell.width, cell.height);
      ctx.clip();
      ctx.strokeStyle = theme.caliper;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      // Horizontal/vertical reference guides make interval/ruler measurement readable.
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, a.y);
      ctx.moveTo(b.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}
