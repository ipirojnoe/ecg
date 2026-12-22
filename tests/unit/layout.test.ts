import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CANVAS_WIDTH,
  PLOT_WIDTH,
  PLOT_X,
  cellXToTime,
  cellYToVoltage,
  computeLayout,
  displayLeadLabel,
  channelOptionValue,
  displayLeadLabels,
  findCellAt,
  isTimeVisibleInCell,
  resolveRecordLead,
  sheetFrame,
  timeToCellX,
  voltageToCellY,
} from '../../src/ecg/layout';
import { computeScale } from '../../src/ecg/transform';

const leads12 = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const scale = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 1 });

describe('ECG layout', () => {
  it('lays out standard 12-lead overview as 4 columns x 3 rows + rhythm strip', () => {
    const layout = computeLayout({
      recordLeads: leads12,
      selectedLead: 'all',
      scale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    expect(layout.mode).toBe('12-lead');
    expect(layout.cells).toHaveLength(13);
    expect(layout.leadsDisplayed).toEqual(leads12);
    const cellI = layout.cells.find((c) => c.lead === 'I')!;
    const cellAvr = layout.cells.find((c) => c.lead === 'aVR')!;
    const cellV6 = layout.cells.find((c) => c.lead === 'V6')!;
    expect(cellI.row).toBe(0);
    expect(cellI.column).toBe(0);
    expect(cellI.timeStartMs).toBe(0);
    expect(cellI.timeEndMs).toBe(2500);
    expect(cellAvr.column).toBe(1);
    expect(cellV6.row).toBe(2);
    expect(cellV6.column).toBe(3);
    expect(cellV6.timeStartMs).toBe(7500);
    expect(cellV6.timeEndMs).toBe(10000);
    expect(layout.rhythmStripe?.lead).toBe('II');
    expect(layout.rhythmStripe?.timeStartMs).toBe(0);
    expect(layout.rhythmStripe?.timeEndMs).toBe(10000);
    expect(layout.width).toBe(CANVAS_WIDTH);
    expect(layout.calibration.width).toBeCloseTo(20, 6);
    expect(layout.calibration.height).toBeCloseTo(40, 6);
    expect(layout.calibration.baselineY).toBe(layout.cells[0].baselineY);
    expect(layout.viewDurationMs).toBe(10000);
  });

  it('handles case-insensitive lead names (PTB-XL uppercase augmented leads)', () => {
    const upper = ['I', 'II', 'III', 'AVR', 'AVL', 'AVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
    expect(resolveRecordLead(upper, 'aVR')).toBe('AVR');
    expect(resolveRecordLead(upper, 'V6')).toBe('V6');
    const layout = computeLayout({
      recordLeads: upper,
      selectedLead: 'all',
      scale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    expect(layout.cells.find((c) => c.lead === 'AVR')?.displayLabel).toBe('aVR');
  });

  it('creates single-lead layout for selected lead and clamps/accepts canonical alias', () => {
    const layout = computeLayout({
      recordLeads: leads12,
      selectedLead: 'avr',
      scale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    expect(layout.mode).toBe('single-lead');
    expect(layout.cells).toHaveLength(1);
    expect(layout.cells[0].lead).toBe('aVR');
    expect(layout.leadsDisplayed).toEqual(['aVR']);
    expect(layout.rhythmStripe).toBeNull();
    expect(layout.height).toBeGreaterThan(300);
  });

  it('creates stacked full-width layout for 2-lead records', () => {
    const layout = computeLayout({
      recordLeads: ['MLII', 'V1'],
      selectedLead: 'all',
      scale,
      viewStartMs: 0,
      durationMs: 1800000,
    });
    expect(layout.mode).toBe('two-lead-all');
    expect(layout.cells).toHaveLength(2);
    expect(layout.cells[0].timeStartMs).toBe(0);
    expect(layout.cells[0].timeEndMs).toBe(10000);
    expect(layout.cells[1].lead).toBe('V1');
    expect(layout.rhythmStripe).toBeNull();
  });

  it('clamps long-record focus window start', () => {
    const layout = computeLayout({
      recordLeads: ['MLII', 'V1'],
      selectedLead: 'all',
      scale,
      viewStartMs: 599000,
      durationMs: 900000,
    });
    expect(layout.viewStartMs).toBe(599000);
    expect(layout.viewEndMs).toBe(609000);
    const clamped = computeLayout({
      recordLeads: ['MLII', 'V1'],
      selectedLead: 'all',
      scale,
      viewStartMs: 899000,
      durationMs: 900000,
    });
    expect(clamped.viewStartMs).toBe(890000);
  });

  it('maps cells to time/voltage and back', () => {
    const layout = computeLayout({
      recordLeads: leads12,
      selectedLead: 'all',
      scale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    const cell = layout.cells.find((c) => c.lead === 'V5')!;
    const x = cellXToTime(cell, cell.x + 100, layout.pxPerMs);
    expect(x).toBeCloseTo(cell.timeStartMs + 1000, 6);
    expect(timeToCellX(cell, x, layout.pxPerMs)).toBeCloseTo(cell.x + 100, 6);
    const y = voltageToCellY(cell, 0.5, layout.pxPerMv);
    expect(y).toBeLessThan(cell.baselineY);
    expect(cellYToVoltage(cell, y, layout.pxPerMv)).toBeCloseTo(0.5, 6);
    expect(isTimeVisibleInCell(cell, cell.timeStartMs)).toBe(true);
    expect(isTimeVisibleInCell(cell, cell.timeEndMs)).toBe(true);
    expect(isTimeVisibleInCell(cell, cell.timeStartMs - 1)).toBe(false);
    const hit = findCellAt(layout, cell.x + 10, cell.y + 10);
    expect(hit?.lead).toBe(cell.lead);
    expect(findCellAt(layout, PLOT_X - 5, 10)).toBeNull();
    expect(PLOT_WIDTH).toBe(1000);
  });

  it('formats lead labels', () => {
    expect(displayLeadLabel('avr')).toBe('aVR');
    expect(displayLeadLabel('II')).toBe('II');
    expect(displayLeadLabel('ECG')).toBe('Отведение не указано');
    // The ECG fragment database numbers the column of its file and does not name the lead.
    expect(displayLeadLabel('col 1')).toBe('Отведение не указано');
  });

  it('a record shorter than the window ends inside it: cells stop at its end', () => {
    // 2.884 s fragment at 25 mm/s: the 10 s window is longer than the record.
    for (const selectedLead of ['all', 'col 1']) {
      const layout = computeLayout({
        recordLeads: ['col 1'],
        selectedLead,
        scale,
        viewStartMs: 0,
        durationMs: 2884,
      });
      expect(layout.viewDurationMs).toBe(10000);
      expect(layout.viewEndMs).toBe(2884);
      expect(layout.cells).toHaveLength(1);
      expect(layout.cells[0].timeEndMs).toBe(2884);
      expect(layout.cells[0].width).toBeCloseTo(2884 * layout.pxPerMs, 9);
      // Millimetres stay physical: the end of the record is where 25 mm/s puts it.
      expect(timeToCellX(layout.cells[0], 2884, layout.pxPerMs)).toBeCloseTo(
        layout.cells[0].x + layout.cells[0].width,
        9,
      );
    }
    const stacked = computeLayout({
      recordLeads: ['MLII', 'V1'],
      selectedLead: 'all',
      scale,
      viewStartMs: 0,
      durationMs: 4000,
    });
    expect(stacked.cells.map((c) => c.timeEndMs)).toEqual([4000, 4000]);
    const ptb = computeLayout({
      recordLeads: leads12,
      selectedLead: 'all',
      scale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    expect(ptb.viewEndMs).toBe(10000);
    expect(ptb.rhythmStripe?.width).toBe(PLOT_WIDTH);
  });

  it('preserves channel identity for duplicate lead names and selects the exact channel', () => {
    expect(displayLeadLabels(['ECG', 'ECG'])).toEqual(['Отведение не указано 1', 'Отведение не указано 2']);
    expect(displayLeadLabel('ECG')).toBe('Отведение не указано');
    expect(channelOptionValue(['ECG', 'ECG'], 1)).toBe('channel:1');
    expect(channelOptionValue(['MLII', 'V1'], 1)).toBe('V1');
    const all = computeLayout({
      recordLeads: ['ECG', 'ECG'],
      selectedLead: 'all',
      scale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    expect(all.cells.map((c) => c.leadIndex)).toEqual([0, 1]);
    expect(all.cells.map((c) => c.displayLabel)).toEqual([
      'Отведение не указано 1',
      'Отведение не указано 2',
    ]);
    const single = computeLayout({
      recordLeads: ['ECG', 'ECG'],
      selectedLead: 'channel:1',
      scale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    expect(single.mode).toBe('single-lead');
    expect(single.selectedLead).toBe('channel:1');
    expect(single.cells[0].leadIndex).toBe(1);
    expect(single.cells[0].lead).toBe('ECG');
    expect(single.cells[0].displayLabel).toBe('Отведение не указано 2');
  });

  it('tracks leadIndex in standard 12-lead and rhythm cells', () => {
    const layout = computeLayout({
      recordLeads: leads12,
      selectedLead: 'all',
      scale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    for (const cell of layout.cells) expect(cell.leadIndex).toBe(leads12.indexOf(cell.lead));
    expect(layout.rhythmStripe?.leadIndex).toBe(leads12.indexOf('II'));
  });

  it('reports calibration pulse fits=false at high zoom/gain without clamping geometry', () => {
    const high = computeScale({ speedMmPerSec: 50, gainMmPerMv: 20, zoom: 2 });
    const layout = computeLayout({
      recordLeads: leads12,
      selectedLead: 'all',
      scale: high,
      viewStartMs: 0,
      durationMs: 10000,
    });
    expect(layout.calibration.fits).toBe(false);
    expect(layout.calibration.width).toBeCloseTo(200 * high.pxPerMs, 6);
    expect(layout.calibration.width).toBeGreaterThan(56);
    expect(layout.calibration.height).toBeCloseTo(high.pxPerMv, 6);
  });

  it('keeps the default geometry for the default width', () => {
    expect(sheetFrame()).toEqual({ width: CANVAS_WIDTH, plotX: PLOT_X, plotWidth: PLOT_WIDTH, pxPerMm: 4 });
  });

  it('at any width from 320 to 2560 px all cells are inside the canvas and do not overlap', () => {
    const records = [leads12, ['MLII', 'V1'], ['MLII', 'V1', 'V2']];
    fc.assert(
      fc.property(
        fc.integer({ min: 320, max: 2560 }),
        fc.constantFrom(...records),
        fc.boolean(),
        (canvasWidth, recordLeads, single) => {
          const { pxPerMm } = sheetFrame(canvasWidth);
          const layout = computeLayout({
            recordLeads,
            selectedLead: single ? recordLeads[0] : 'all',
            scale: computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 1, pxPerMm }),
            viewStartMs: 0,
            durationMs: 10000,
            canvasWidth,
          });
          expect(layout.width).toBe(canvasWidth);
          expect(layout.viewDurationMs).toBeCloseTo(10000, 6);
          expect(layout.calibration.fits).toBe(true);
          const eps = 1e-6;
          layout.cells.forEach((a, i) => {
            expect(a.x).toBeGreaterThanOrEqual(layout.plotX - eps);
            expect(a.y).toBeGreaterThanOrEqual(layout.plotY);
            expect(a.x + a.width).toBeLessThanOrEqual(layout.width + eps);
            expect(a.y + a.height).toBeLessThanOrEqual(layout.height);
            for (const b of layout.cells.slice(i + 1)) {
              const apart =
                a.x + a.width <= b.x + eps ||
                b.x + b.width <= a.x + eps ||
                a.y + a.height <= b.y + eps ||
                b.y + b.height <= a.y + eps;
              expect(apart, `${a.id} and ${b.id} at ${canvasWidth} px`).toBe(true);
            }
          });
        },
      ),
    );
  });

  it('rejects empty lead list', () => {
    expect(() =>
      computeLayout({ recordLeads: [], selectedLead: 'all', scale, viewStartMs: 0, durationMs: 10000 }),
    ).toThrow();
  });
});
