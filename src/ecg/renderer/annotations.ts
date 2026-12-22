import type { AnnotationDoc } from '../../medical/schemas';
import { isTimeVisibleInCell, type EcgLayout, type PlotCell } from '../layout';
import type { EcgTheme } from '../theme';
import { CANVAS_FONT_FAMILY } from './text';

/** Rhythm segments are a tint behind the trace. */
const RHYTHM_FILL_ALPHA = 0.14;

function annotationColor(wave: string | undefined, theme: EcgTheme): string {
  if (wave === 'P') return theme.annotationP;
  if (wave === 'QRS') return theme.annotationQrs;
  if (wave === 'T') return theme.annotationT;
  return theme.annotationQrs;
}

export function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  cell: PlotCell,
  layout: EcgLayout,
  annotations: AnnotationDoc,
  theme: EcgTheme,
): { markers: number; segments: number } {
  let markers = 0;
  let segments = 0;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x, cell.y, cell.width, cell.height);
  ctx.clip();

  // Rhythm segments (VFDB)
  for (const seg of annotations.rhythm_annotations) {
    const start = Math.max(seg.start_ms, cell.timeStartMs);
    const end = Math.min(seg.end_ms, cell.timeEndMs);
    if (end <= start) continue;
    const x1 = cell.x + (start - cell.timeStartMs) * layout.pxPerMs;
    const x2 = cell.x + (end - cell.timeStartMs) * layout.pxPerMs;
    ctx.fillStyle = seg.rhythm_label === 'NOISE' ? theme.label : theme.highlight;
    ctx.globalAlpha = RHYTHM_FILL_ALPHA;
    ctx.fillRect(x1, cell.y, Math.max(1, x2 - x1), cell.height);
    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.label;
    ctx.font = `10px ${CANVAS_FONT_FAMILY}`;
    if (x2 - x1 > 28) ctx.fillText(seg.rhythm_label, x1 + 3, cell.y + 12);
    markers += 1;
    segments += 1;
  }

  // Event markers. Per-lead annotations are shown in their matching lead cell;
  // record-level beat annotations (MIT-BIH) are shown on every cell.
  for (const ev of annotations.events) {
    const eventLead = ev.lead ?? null;
    const matchesLead = eventLead ? eventLead === cell.lead : annotations.lead_scope === 'record_level';
    if (!matchesLead) continue;
    const isBeatTick = ev.kind === 'beat' || ev.kind === 'rhythm_or_comment';
    if (isBeatTick) {
      if (!isTimeVisibleInCell(cell, ev.time_ms)) continue;
      const x = cell.x + (ev.time_ms - cell.timeStartMs) * layout.pxPerMs;
      ctx.strokeStyle = ev.symbol === 'V' ? theme.annotationQrs : theme.label;
      ctx.lineWidth = ev.symbol === 'V' ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(x, cell.y + cell.height - 10);
      ctx.lineTo(x, cell.y + cell.height - 2);
      ctx.stroke();
      markers += 1;
      continue;
    }
    if (!isTimeVisibleInCell(cell, ev.time_ms)) continue;
    const x = cell.x + (ev.time_ms - cell.timeStartMs) * layout.pxPerMs;
    const color = annotationColor(ev.wave, theme);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = ev.kind === 'peak' ? 1.4 : 1;
    ctx.globalAlpha = ev.kind === 'peak' ? 0.95 : 0.55;
    ctx.beginPath();
    ctx.moveTo(x, cell.y);
    ctx.lineTo(x, cell.y + cell.height);
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (ev.kind === 'peak') {
      ctx.beginPath();
      ctx.arc(x, cell.y + 8, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    markers += 1;
  }
  ctx.restore();
  return { markers, segments };
}
