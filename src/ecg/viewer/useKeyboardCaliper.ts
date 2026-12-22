import type { Dispatch, FocusEvent, KeyboardEvent } from 'react';
import { isTimeVisibleInCell, timeToCellX, voltageToCellY, type EcgLayout, type PlotCell } from '../layout';
import type { CursorState } from '../renderer';
import type { DecodedSignal } from '../signal';
import { clampViewStart, type Speed } from '../transform';
import type { PlacedPoint, ViewerAction, ViewerState } from './useViewerState';

const PAN_STEP_MS = 1000;
const LARGE_STEP = 5;
/** The cursor appears a little inside the lead, where its line is visible. */
const FIRST_SHARE = 0.1;

type CursorTime = Pick<CursorState, 'cellId' | 'timeMs'>;

/** One millimetre of paper (40 ms at 25 mm/s, 20 ms at 50 mm/s); with Shift — five. The zoom does not matter. */
export function cursorStepMs(speed: Speed, large: boolean): number {
  return ((large ? LARGE_STEP : 1) * 1000) / speed;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** Starts in the recommended lead, else on the rhythm strip (it shows the whole window), else in the first lead. */
export function firstCursor(layout: EcgLayout, speed: Speed, recommendedLead: string | null): CursorTime {
  const cell = layout.cells.find((c) => c.lead === recommendedLead) ?? layout.rhythmStripe ?? layout.cells[0];
  const step = cursorStepMs(speed, false);
  const offset = Math.round(((cell.timeEndMs - cell.timeStartMs) * FIRST_SHARE) / step) * step;
  return { cellId: cell.id, timeMs: cell.timeStartMs + offset };
}

/** Moves the cursor along its lead; at the edge of the window the window moves too, never beyond the record. */
export function moveCursor(
  layout: EcgLayout,
  cursor: CursorTime,
  deltaMs: number,
  durationMs: number,
): CursorTime & { startMs: number } {
  const cell = layout.cells.find((c) => c.id === cursor.cellId) ?? layout.cells[0];
  const wanted = clamp(cursor.timeMs + deltaMs, 0, durationMs);
  const outside = Math.min(0, wanted - cell.timeStartMs) + Math.max(0, wanted - cell.timeEndMs);
  const startMs = clampViewStart(layout.viewStartMs + outside, layout.viewDurationMs, durationMs);
  const shift = startMs - layout.viewStartMs;
  const end = Math.min(cell.timeEndMs + shift, durationMs);
  return { cellId: cell.id, timeMs: clamp(wanted, cell.timeStartMs + shift, end), startMs };
}

/** Previous or next lead. The moment stays if that lead shows it, else the cursor keeps its place in the window. */
export function switchLead(
  layout: EcgLayout,
  cursor: CursorTime,
  direction: 1 | -1,
  durationMs: number,
): CursorTime {
  const index = layout.cells.findIndex((c) => c.id === cursor.cellId);
  const from = layout.cells[index];
  const to = layout.cells[index + direction];
  if (!from || !to) return cursor;
  if (isTimeVisibleInCell(to, cursor.timeMs)) return { cellId: to.id, timeMs: cursor.timeMs };
  const share = (cursor.timeMs - from.timeStartMs) / (from.timeEndMs - from.timeStartMs);
  const timeMs = to.timeStartMs + share * (to.timeEndMs - to.timeStartMs);
  return { cellId: to.id, timeMs: clamp(timeMs, to.timeStartMs, Math.min(to.timeEndMs, durationMs)) };
}

/** Voltage of the trace at a moment: the keyboard cursor always stands on the signal. */
export function voltageAt(signal: DecodedSignal, leadIndex: number, timeMs: number): number {
  const sample = Math.round((timeMs * signal.sampleRateHz) / 1000);
  return signal.physicalByLead[leadIndex][clamp(sample, 0, signal.nSamples - 1)];
}

function cursorPoint(layout: EcgLayout, cell: PlotCell, cursor: CursorState): PlacedPoint {
  return {
    ...cursor,
    x: timeToCellX(cell, cursor.timeMs, layout.pxPerMs),
    y: voltageToCellY(cell, cursor.voltageMv, layout.pxPerMv),
    lead: cell.lead,
    leadIndex: cell.leadIndex,
  };
}

/** Scrolls a sheet wider than its frame so that the cursor stays in sight. */
function scrollToCursor(scroller: HTMLElement | null, x: number): void {
  if (!scroller) return;
  const margin = scroller.clientWidth * FIRST_SHARE;
  const left = scroller.scrollLeft;
  if (x < left + margin || x > left + scroller.clientWidth - margin)
    scroller.scrollLeft = x - scroller.clientWidth / 2;
}

interface KeyboardCaliperInput {
  layout: EcgLayout;
  /** CSS pixels per pixel of the layout. */
  cssScale: number;
  scroller: HTMLElement | null;
  state: ViewerState;
  signal: DecodedSignal | null;
  recommendedLead: string | null;
  dispatch: Dispatch<ViewerAction>;
}

/** Keys of the focused canvas (contract: plan T4.3). */
export function useKeyboardCaliper(input: KeyboardCaliperInput) {
  const { layout, state, signal, recommendedLead, dispatch } = input;
  const { tool, speed, durationMs } = state;

  const current = (): CursorTime => {
    const { cursor } = state;
    const cell = cursor && layout.cells.find((c) => c.id === cursor.cellId);
    if (!cursor || !cell) return firstCursor(layout, speed, recommendedLead);
    // The window may have been moved by the mouse: bring the cursor back into sight.
    return { cellId: cell.id, timeMs: clamp(cursor.timeMs, cell.timeStartMs, cell.timeEndMs) };
  };
  const show = (next: CursorTime & { startMs?: number }): CursorState | null => {
    const cell = layout.cells.find((c) => c.id === next.cellId);
    if (!signal || !cell) return null;
    const { cellId, timeMs, startMs = layout.viewStartMs } = next;
    const x = timeToCellX(cell, timeMs - (startMs - layout.viewStartMs), layout.pxPerMs);
    scrollToCursor(input.scroller, x * input.cssScale);
    const cursor = { cellId, timeMs, voltageMv: voltageAt(signal, cell.leadIndex, timeMs) };
    dispatch({ type: 'cursor', cursor, startMs });
    return cursor;
  };
  const place = () => {
    const cursor = show(current());
    const cell = cursor && layout.cells.find((c) => c.id === cursor.cellId);
    if (cell) dispatch({ type: 'point', point: cursorPoint(layout, cell, cursor) });
  };

  /** True when the key belongs to the viewer. */
  const handle = (key: string, shift: boolean): boolean => {
    const measuring = tool !== 'pan';
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowRight': {
        const direction = key === 'ArrowLeft' ? -1 : 1;
        if (measuring)
          show(moveCursor(layout, current(), direction * cursorStepMs(speed, shift), durationMs));
        else dispatch({ type: 'panBy', deltaMs: direction * (shift ? LARGE_STEP : 1) * PAN_STEP_MS });
        return true;
      }
      case 'ArrowUp':
      case 'ArrowDown':
        if (measuring) show(switchLead(layout, current(), key === 'ArrowUp' ? -1 : 1, durationMs));
        return measuring;
      case 'Enter':
      case ' ':
        if (measuring) place();
        return measuring;
      case 'Escape':
        dispatch(state.help ? { type: 'help', open: false } : { type: 'clearCaliper' });
        return state.help || state.caliper !== null;
      case '+':
      case '=':
        dispatch({ type: 'zoomStep', direction: 1 });
        return true;
      case '-':
        dispatch({ type: 'zoomStep', direction: -1 });
        return true;
      case '?':
        dispatch({ type: 'help' });
        return true;
      default:
        return false;
    }
  };

  return {
    onKeyDown(e: KeyboardEvent) {
      // Browser shortcuts such as Ctrl + «+» stay with the browser.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (handle(e.key, e.shiftKey)) e.preventDefault();
    },
    onFocus(e: FocusEvent<HTMLElement>) {
      if (tool !== 'pan' && !state.cursor && e.currentTarget.matches(':focus-visible')) show(current());
    },
  };
}
