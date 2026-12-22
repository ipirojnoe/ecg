import { ru } from '../../copy/ru';
import { timeToCellX, voltageToCellY, type EcgLayout, type PlotCell } from '../layout';
import { decimateMinMax, signalSampleToTimeMs, visibleSampleRange, type DecodedSignal } from '../signal';
import type { EcgTheme } from '../theme';
import { CANVAS_FONT_FAMILY, isNarrow } from './text';

export function drawCellLabel(ctx: CanvasRenderingContext2D, cell: PlotCell, theme: EcgTheme): void {
  ctx.save();
  ctx.fillStyle = theme.label;
  ctx.font = `600 12px ${CANVAS_FONT_FAMILY}`;
  ctx.fillText(
    cell.kind === 'rhythm' ? ru.ecg.rhythmStrip(cell.displayLabel) : cell.displayLabel,
    cell.x + 5,
    cell.y + 14,
  );
  ctx.restore();
}

export function drawSignalTrace(
  ctx: CanvasRenderingContext2D,
  cell: PlotCell,
  layout: EcgLayout,
  signal: DecodedSignal,
  theme: EcgTheme,
  lineScale = 1,
): { points: number; drawn: boolean } {
  const leadIdx = Number.isInteger(cell.leadIndex) ? cell.leadIndex : signal.leads.indexOf(cell.lead);
  if (leadIdx < 0 || leadIdx >= signal.physicalByLead.length) return { points: 0, drawn: false };
  const samples = signal.physicalByLead[leadIdx];
  const fs = signal.sampleRateHz;
  const { start, end } = visibleSampleRange(cell.timeStartMs, cell.timeEndMs, fs, signal.nSamples);
  if (end <= start) return { points: 0, drawn: false };
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x, cell.y, cell.width, cell.height);
  ctx.clip();
  ctx.strokeStyle = theme.trace;
  ctx.lineWidth = (isNarrow(layout) ? 1.1 : 1.5) * lineScale;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const visibleCount = end - start;
  let points = 0;
  if (visibleCount <= 20_000) {
    ctx.beginPath();
    let started = false;
    for (let i = start; i < end; i++) {
      const tMs = signalSampleToTimeMs(i, fs);
      const x = timeToCellX(cell, tMs, layout.pxPerMs);
      const y = voltageToCellY(cell, samples[i], layout.pxPerMv);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
      points += 1;
    }
    ctx.stroke();
  } else {
    const columns = Math.max(1, Math.ceil(cell.width));
    const env = decimateMinMax(samples, start, end, columns);
    ctx.beginPath();
    for (let c = 0; c < columns; c++) {
      const x = cell.x + ((c + 0.5) / columns) * cell.width;
      const yMaxVoltage = voltageToCellY(cell, env.maxs[c], layout.pxPerMv);
      const yMinVoltage = voltageToCellY(cell, env.mins[c], layout.pxPerMv);
      ctx.moveTo(x, yMaxVoltage);
      ctx.lineTo(x, Math.max(yMinVoltage, yMaxVoltage + 0.5));
      points += 2;
    }
    ctx.stroke();
  }
  ctx.restore();
  return { points, drawn: true };
}
