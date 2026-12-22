import type { Scale } from './transform';
import { clampViewStart, viewDurationMs } from './transform';
import { ecg as ecgCopy } from '../copy/ru/ecg';

export const CANVAS_WIDTH = 1092;
export const PLOT_X = 80;
export const PLOT_WIDTH = 1000; // 1000 px = 250 mm at 4 px/mm (exact 10 s at 25 mm/s, zoom 1)
export const PLOT_Y = 24;
export const PLOT_BOTTOM_MARGIN = 18;
/** Width of the time axis in millimetres of ECG paper: 10 s at 25 mm/s, 5 s at 50 mm/s. */
export const SHEET_MM = 250;
const MIN_CANVAS_WIDTH = 240;
const MIN_PLOT_X = 36;
const MIN_PLOT_RIGHT = 4;

/** Horizontal geometry of a canvas of the given width; the gutter on the left holds the calibration pulse. */
export interface SheetFrame {
  width: number;
  plotX: number;
  plotWidth: number;
  /** CSS pixels per millimetre at zoom 1: the sheet always takes the whole plot width. */
  pxPerMm: number;
}

export function sheetFrame(canvasWidth: number = CANVAS_WIDTH): SheetFrame {
  const width = Math.max(MIN_CANVAS_WIDTH, Math.floor(canvasWidth));
  const share = width / CANVAS_WIDTH;
  const plotX = Math.max(MIN_PLOT_X, Math.round(PLOT_X * share));
  const right = Math.max(MIN_PLOT_RIGHT, Math.round((CANVAS_WIDTH - PLOT_X - PLOT_WIDTH) * share));
  const plotWidth = width - plotX - right;
  return { width, plotX, plotWidth, pxPerMm: plotWidth / SHEET_MM };
}

const STANDARD_12_LEAD_MATRIX: string[][] = [
  ['I', 'aVR', 'V1', 'V4'],
  ['II', 'aVL', 'V2', 'V5'],
  ['III', 'aVF', 'V3', 'V6'],
];

export type LayoutMode = '12-lead' | 'two-lead-all' | 'single-lead';

export interface PlotCell {
  id: string;
  lead: string;
  /** Zero-based channel index in the source signal record (disambiguates duplicate lead names). */
  leadIndex: number;
  /** Canonical display label (e.g. aVR); unnamed or duplicate channels are numbered: «Отведение не указано 1». */
  displayLabel: string;
  x: number;
  y: number;
  width: number;
  height: number;
  baselineY: number;
  timeStartMs: number;
  timeEndMs: number;
  column?: number;
  row: number;
  kind: 'lead' | 'rhythm';
  /** Visual baseline offset (mV) used only for displaying the trace centered around its median. */
  displayOffsetMv: number;
}

export interface EcgLayout {
  mode: LayoutMode;
  width: number;
  height: number;
  plotX: number;
  plotY: number;
  plotWidth: number;
  pxPerMs: number;
  pxPerMv: number;
  viewStartMs: number;
  viewDurationMs: number;
  viewEndMs: number;
  cells: PlotCell[];
  leadsDisplayed: string[];
  selectedLead: string;
  rhythmStripe: PlotCell | null;
  calibration: {
    x: number;
    baselineY: number;
    width: number;
    height: number;
    /** True only when the full 0.2 s x 1 mV pulse fits without clamping/clipping. */
    fits: boolean;
  };
}

function normalizeLeadName(name: string): string {
  return name.trim().toLowerCase();
}

export function resolveRecordLead(leads: string[], canonical: string): string | null {
  const target = normalizeLeadName(canonical);
  return leads.find((l) => normalizeLeadName(l) === target) ?? null;
}

export function displayLeadLabel(lead: string): string {
  const map: Record<string, string> = {
    i: 'I',
    ii: 'II',
    iii: 'III',
    avr: 'aVR',
    avl: 'aVL',
    avf: 'aVF',
    v1: 'V1',
    v2: 'V2',
    v3: 'V3',
    v4: 'V4',
    v5: 'V5',
    v6: 'V6',
  };
  const key = normalizeLeadName(lead);
  // «col 1» numbers a column of the file, «ECG» (VFDB) only says it is an ECG: neither says which lead it is.
  if (/^(col \d+|ecg)$/.test(key)) return ecgCopy.unnamedLead;
  return map[key] ?? lead;
}

/** Display labels for every channel; duplicate source names are disambiguated by channel number only. */
export function displayLeadLabels(recordLeads: string[]): string[] {
  const counts = new Map<string, number>();
  for (const lead of recordLeads) {
    const key = normalizeLeadName(lead);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return recordLeads.map((lead, idx) => {
    const base = displayLeadLabel(lead);
    return (counts.get(normalizeLeadName(lead)) ?? 0) > 1 ? `${base} ${idx + 1}` : base;
  });
}

/** Stable option value for the lead selector; duplicate channel names use explicit index tokens. */
export function channelOptionValue(recordLeads: string[], index: number): string {
  const lead = recordLeads[index];
  const duplicates = recordLeads.filter((l) => normalizeLeadName(l) === normalizeLeadName(lead)).length > 1;
  return duplicates ? `channel:${index}` : lead;
}

function offsetFor(
  lead: string,
  leadIndex: number,
  displayOffsetsMv: Record<string, number>,
  displayOffsetsByIndex?: number[],
): number {
  if (displayOffsetsByIndex && Number.isFinite(displayOffsetsByIndex[leadIndex])) {
    return displayOffsetsByIndex[leadIndex] ?? 0;
  }
  return displayOffsetsMv[lead] ?? 0;
}

export function computeLayout(args: {
  recordLeads: string[];
  selectedLead: string; // 'all', exact record lead name, canonical alias, or 'channel:<index>'
  scale: Scale;
  viewStartMs: number;
  durationMs: number;
  /** Optional per-lead median voltage used to center the displayed trace without changing physical scale. */
  displayOffsetsMv?: Record<string, number>;
  /** Optional per-channel offsets keyed by source channel index (handles duplicate lead names). */
  displayOffsetsByIndex?: number[];
  /** Canvas width in CSS px; `scale` must be computed with the `pxPerMm` of the same frame. */
  canvasWidth?: number;
}): EcgLayout {
  const { recordLeads, scale, durationMs, displayOffsetsMv = {}, displayOffsetsByIndex } = args;
  if (recordLeads.length === 0) throw new Error('Record has no leads');
  const { pxPerMs, pxPerMv } = scale;
  const frame = sheetFrame(args.canvasWidth);
  // Rows keep their height in millimetres; a narrow canvas gives them more, or the traces would not be readable.
  const rowHeight = (px: number, min: number) =>
    Math.max(min, Math.round((px * frame.plotWidth) / PLOT_WIDTH));
  const viewDuration = viewDurationMs(frame.plotWidth, pxPerMs);
  const rawStart = args.viewStartMs;
  const viewStart = clampViewStart(rawStart, viewDuration, durationMs);
  const viewEnd = viewStart + viewDuration;
  // A record shorter than the window ends inside it: its cells stop there instead of empty paper going on.
  const shownEnd = durationMs > 0 ? Math.min(viewEnd, Math.max(viewStart, durationMs)) : viewEnd;
  const shownWidth = shownEnd === viewEnd ? frame.plotWidth : (shownEnd - viewStart) * pxPerMs;
  const selectedLead = args.selectedLead;
  const labels = displayLeadLabels(recordLeads);
  const cells: PlotCell[] = [];
  let mode: LayoutMode;
  let height: number;
  let rhythmStripe: PlotCell | null = null;

  const all12 = recordLeads.length === 12;

  if (selectedLead !== 'all') {
    let actualIndex: number;
    if (selectedLead.startsWith('channel:')) {
      const parsed = Number(selectedLead.slice('channel:'.length));
      actualIndex = Number.isInteger(parsed) && parsed >= 0 && parsed < recordLeads.length ? parsed : 0;
    } else {
      const matched = recordLeads.includes(selectedLead)
        ? selectedLead
        : resolveRecordLead(recordLeads, selectedLead);
      actualIndex = matched ? recordLeads.indexOf(matched) : 0;
    }
    const actual = recordLeads[actualIndex];
    const duplicate =
      recordLeads.filter((l) => normalizeLeadName(l) === normalizeLeadName(actual)).length > 1;
    const selectedValue = duplicate ? `channel:${actualIndex}` : actual;
    mode = 'single-lead';
    const cellH = rowHeight(360, 220);
    height = PLOT_Y + cellH + PLOT_BOTTOM_MARGIN;
    const cell: PlotCell = {
      id: `single-${actualIndex}`,
      lead: actual,
      leadIndex: actualIndex,
      displayLabel: labels[actualIndex],
      x: frame.plotX,
      y: PLOT_Y,
      width: shownWidth,
      height: cellH,
      baselineY: PLOT_Y + cellH / 2,
      timeStartMs: viewStart,
      timeEndMs: shownEnd,
      row: 0,
      kind: 'lead',
      displayOffsetMv: offsetFor(actual, actualIndex, displayOffsetsMv, displayOffsetsByIndex),
    };
    cells.push(cell);
    return buildLayoutResult({
      frame,
      mode,
      height,
      pxPerMs,
      pxPerMv,
      viewStart,
      viewDuration,
      viewEnd: shownEnd,
      cells,
      leadsDisplayed: [actual],
      selectedLead: selectedValue,
      rhythmStripe,
      recordLeads,
    });
  }

  if (all12) {
    mode = '12-lead';
    const rowH = rowHeight(112, 52);
    const rowGap = 6;
    const rhythmH = rowHeight(144, 64);
    const rhythmGap = 12;
    // The four columns share what is shown, so every lead is on the sheet even when the record ends early.
    const colW = shownWidth / 4;
    const gridTop = PLOT_Y;
    const gridHeight = 3 * rowH + 2 * rowGap;
    const rhythmY = gridTop + gridHeight + rhythmGap;
    height = rhythmY + rhythmH + PLOT_BOTTOM_MARGIN;
    const colDuration = (shownEnd - viewStart) / 4;
    const actualMatrix: (string | null)[][] = STANDARD_12_LEAD_MATRIX.map((row) =>
      row.map((canonical) => resolveRecordLead(recordLeads, canonical)),
    );
    const displayMatrix: (string | null)[][] = STANDARD_12_LEAD_MATRIX.map((row) => row);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 3; r++) {
        const lead = actualMatrix[r][c];
        if (!lead) continue;
        const leadIndex = recordLeads.indexOf(lead);
        const x = frame.plotX + c * colW;
        const y = gridTop + r * (rowH + rowGap);
        const start = viewStart + c * colDuration;
        cells.push({
          id: `lead-${lead}-${r}-${c}`,
          lead,
          leadIndex,
          displayLabel: displayMatrix[r][c] ?? displayLeadLabel(lead),
          x,
          y,
          width: colW,
          height: rowH,
          baselineY: y + rowH / 2,
          timeStartMs: start,
          timeEndMs: start + colDuration,
          column: c,
          row: r,
          kind: 'lead',
          displayOffsetMv: offsetFor(lead, leadIndex, displayOffsetsMv, displayOffsetsByIndex),
        });
      }
    }
    const rhythmLead = resolveRecordLead(recordLeads, 'II') ?? recordLeads[0];
    const rhythmIndex = recordLeads.indexOf(rhythmLead);
    rhythmStripe = {
      id: `rhythm-${rhythmIndex}`,
      lead: rhythmLead,
      leadIndex: rhythmIndex,
      displayLabel: labels[rhythmIndex],
      x: frame.plotX,
      y: rhythmY,
      width: shownWidth,
      height: rhythmH,
      baselineY: rhythmY + rhythmH / 2,
      timeStartMs: viewStart,
      timeEndMs: shownEnd,
      row: 3,
      kind: 'rhythm',
      displayOffsetMv: offsetFor(rhythmLead, rhythmIndex, displayOffsetsMv, displayOffsetsByIndex),
    };
    cells.push(rhythmStripe);
    return buildLayoutResult({
      frame,
      mode,
      height,
      pxPerMs,
      pxPerMv,
      viewStart,
      viewDuration,
      viewEnd: shownEnd,
      cells,
      leadsDisplayed: recordLeads.slice(),
      selectedLead: 'all',
      rhythmStripe,
      recordLeads,
    });
  }

  // Generic stacked full-width channels (2-lead records or other multi-channel records).
  mode = 'two-lead-all';
  const count = recordLeads.length;
  const rowH = count <= 2 ? rowHeight(180, 120) : rowHeight(120, 72);
  const gap = 8;
  height = PLOT_Y + count * rowH + (count - 1) * gap + PLOT_BOTTOM_MARGIN;
  recordLeads.forEach((lead, idx) => {
    const y = PLOT_Y + idx * (rowH + gap);
    cells.push({
      id: `lead-${idx}`,
      lead,
      leadIndex: idx,
      displayLabel: labels[idx],
      x: frame.plotX,
      y,
      width: shownWidth,
      height: rowH,
      baselineY: y + rowH / 2,
      timeStartMs: viewStart,
      timeEndMs: shownEnd,
      row: idx,
      kind: 'lead',
      displayOffsetMv: offsetFor(lead, idx, displayOffsetsMv, displayOffsetsByIndex),
    });
  });
  return buildLayoutResult({
    frame,
    mode,
    height,
    pxPerMs,
    pxPerMv,
    viewStart,
    viewDuration,
    viewEnd: shownEnd,
    cells,
    leadsDisplayed: recordLeads.slice(),
    selectedLead: 'all',
    rhythmStripe: null,
    recordLeads,
  });
}

function buildLayoutResult(args: {
  frame: SheetFrame;
  mode: LayoutMode;
  height: number;
  pxPerMs: number;
  pxPerMv: number;
  viewStart: number;
  viewDuration: number;
  /** End of the shown part: the window, or the record if it ends earlier. */
  viewEnd: number;
  cells: PlotCell[];
  leadsDisplayed: string[];
  selectedLead: string;
  rhythmStripe: PlotCell | null;
  recordLeads: string[];
}): EcgLayout {
  const firstCell = args.cells[0];
  const pulseWidth = 200 * args.pxPerMs; // 0.2 s in ms
  const pulseHeight = 1 * args.pxPerMv;
  const baselineY = firstCell ? firstCell.baselineY : PLOT_Y + 60;
  const { frame } = args;
  const x = frame.plotX - 12 - pulseWidth;
  // Full-sized pulse must fit inside canvas left gutter/vertical bounds without clamping.
  const fits =
    pulseWidth >= 2 &&
    pulseHeight >= 2 &&
    x >= 4 &&
    x + pulseWidth + 6 <= frame.plotX - 4 &&
    baselineY - pulseHeight >= 4;
  return {
    mode: args.mode,
    width: frame.width,
    height: args.height,
    plotX: frame.plotX,
    plotY: PLOT_Y,
    plotWidth: frame.plotWidth,
    pxPerMs: args.pxPerMs,
    pxPerMv: args.pxPerMv,
    viewStartMs: args.viewStart,
    viewDurationMs: args.viewDuration,
    viewEndMs: args.viewEnd,
    cells: args.cells,
    leadsDisplayed: args.leadsDisplayed,
    selectedLead: args.selectedLead,
    rhythmStripe: args.rhythmStripe,
    calibration: {
      x: fits ? x : 0,
      baselineY,
      width: pulseWidth,
      height: pulseHeight,
      fits,
    },
  };
}

export function findCellAt(layout: EcgLayout, x: number, y: number): PlotCell | null {
  return layout.cells.find((c) => x >= c.x && x <= c.x + c.width && y >= c.y && y <= c.y + c.height) ?? null;
}

export function cellXToTime(cell: PlotCell, x: number, pxPerMs: number): number {
  return cell.timeStartMs + (x - cell.x) / pxPerMs;
}

export function timeToCellX(cell: PlotCell, timeMs: number, pxPerMs: number): number {
  return cell.x + (timeMs - cell.timeStartMs) * pxPerMs;
}

export function cellYToVoltage(cell: PlotCell, y: number, pxPerMv: number): number {
  return (cell.displayOffsetMv ?? 0) + (cell.baselineY - y) / pxPerMv;
}

export function voltageToCellY(cell: PlotCell, voltageMv: number, pxPerMv: number): number {
  return cell.baselineY - (voltageMv - (cell.displayOffsetMv ?? 0)) * pxPerMv;
}

export function isTimeVisibleInCell(cell: PlotCell, timeMs: number): boolean {
  return timeMs >= cell.timeStartMs && timeMs <= cell.timeEndMs;
}
