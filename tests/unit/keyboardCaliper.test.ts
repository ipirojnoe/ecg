import { describe, expect, it } from 'vitest';
import { computeLayout } from '../../src/ecg/layout';
import { computeScale } from '../../src/ecg/transform';
import {
  cursorStepMs,
  firstCursor,
  moveCursor,
  switchLead,
  voltageAt,
} from '../../src/ecg/viewer/useKeyboardCaliper';

const LEADS = ['I', 'II', 'III', 'AVR', 'AVL', 'AVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const layoutOf = (over: { leads?: string[]; durationMs?: number; startMs?: number; zoom?: number } = {}) =>
  computeLayout({
    recordLeads: over.leads ?? LEADS,
    selectedLead: 'all',
    scale: computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: over.zoom ?? 1 }),
    viewStartMs: over.startMs ?? 0,
    durationMs: over.durationMs ?? 10_000,
  });
const cellOf = (layout: ReturnType<typeof layoutOf>, lead: string) =>
  layout.cells.find((c) => c.lead === lead && c.kind === 'lead')!;

describe('keyboard caliper', () => {
  it('one step is 1 mm of paper, a large step is 5 mm', () => {
    expect(cursorStepMs(25, false)).toBe(40);
    expect(cursorStepMs(50, false)).toBe(20);
    expect(cursorStepMs(25, true)).toBe(200);
    expect(cursorStepMs(50, true)).toBe(100);
  });

  it('starts in the recommended lead, else on the rhythm strip, else in the first lead', () => {
    const layout = layoutOf();
    expect(firstCursor(layout, 25, 'V2').cellId).toBe(cellOf(layout, 'V2').id);
    expect(firstCursor(layout, 25, null)).toEqual({ cellId: layout.rhythmStripe!.id, timeMs: 1_000 });
    const two = layoutOf({ leads: ['MLII', 'V1'] });
    expect(firstCursor(two, 25, null).cellId).toBe(two.cells[0].id);
  });

  it('25 steps at 25 mm/s are exactly 1000 ms', () => {
    const layout = layoutOf();
    const first = firstCursor(layout, 25, null);
    let cursor = first;
    for (let i = 0; i < 25; i += 1) cursor = moveCursor(layout, cursor, cursorStepMs(25, false), 10_000);
    expect(cursor.timeMs - first.timeMs).toBe(1_000);
  });

  it('stops at the edges of the record', () => {
    const layout = layoutOf();
    const { id } = layout.rhythmStripe!;
    expect(moveCursor(layout, { cellId: id, timeMs: 20 }, -40, 10_000).timeMs).toBe(0);
    expect(moveCursor(layout, { cellId: id, timeMs: 9_990 }, 40, 10_000).timeMs).toBe(10_000);
    // A record shorter than the window: the empty paper after it is not measured.
    expect(moveCursor(layoutOf({ durationMs: 8_000 }), { cellId: id, timeMs: 7_990 }, 40, 8_000).timeMs).toBe(
      8_000,
    );
  });

  it('stops at the edge of a lead when the whole record is visible', () => {
    const layout = layoutOf();
    const cell = cellOf(layout, 'AVR');
    const next = moveCursor(layout, { cellId: cell.id, timeMs: 4_990 }, 40, 10_000);
    expect(next).toEqual({ cellId: cell.id, timeMs: 5_000, startMs: 0 });
  });

  it('moves the window of a long record together with the cursor', () => {
    const durationMs = 60_000;
    const layout = layoutOf({ leads: ['MLII', 'V1'], durationMs, startMs: 20_000 });
    const { id } = layout.cells[0];
    expect(moveCursor(layout, { cellId: id, timeMs: 29_980 }, 40, durationMs)).toEqual({
      cellId: id,
      timeMs: 30_020,
      startMs: 20_020,
    });
    expect(moveCursor(layout, { cellId: id, timeMs: 20_010 }, -40, durationMs)).toMatchObject({
      timeMs: 19_970,
      startMs: 19_970,
    });
    const last = layoutOf({ leads: ['MLII', 'V1'], durationMs, startMs: 50_000 });
    expect(moveCursor(last, { cellId: id, timeMs: 59_990 }, 200, durationMs)).toMatchObject({
      timeMs: 60_000,
      startMs: 50_000,
    });
  });

  it('switches leads: keeps the moment when the lead shows it, else the place in the window', () => {
    const layout = layoutOf();
    const at = (lead: string, timeMs: number) => ({ cellId: cellOf(layout, lead).id, timeMs });
    expect(switchLead(layout, at('I', 500), 1, 10_000)).toEqual(at('II', 500));
    expect(switchLead(layout, at('III', 500), 1, 10_000)).toEqual(at('AVR', 3_000));
    expect(switchLead(layout, at('I', 500), -1, 10_000)).toEqual(at('I', 500));
    const strip = { cellId: layout.rhythmStripe!.id, timeMs: 8_000 };
    expect(switchLead(layout, at('V6', 8_000), 1, 10_000)).toEqual(strip);
    expect(switchLead(layout, strip, 1, 10_000)).toEqual(strip);
    expect(switchLead(layout, { cellId: 'gone', timeMs: 1 }, 1, 10_000)).toEqual({
      cellId: 'gone',
      timeMs: 1,
    });
  });

  it('the voltage under the cursor is the nearest sample of the signal', () => {
    const signal = {
      sampleRateHz: 500,
      nSamples: 4,
      leads: ['I', 'II'],
      physicalByLead: [new Float64Array([0, 0, 0, 0]), new Float64Array([0.1, 0.2, 0.3, 0.4])],
    };
    expect(voltageAt(signal, 1, 2)).toBe(0.2);
    expect(voltageAt(signal, 1, 4.4)).toBe(0.3);
    expect(voltageAt(signal, 1, 900)).toBe(0.4);
  });
});
