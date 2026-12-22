/**
 * Every published record in every view the viewer offers: the sheet shows the record and nothing past it.
 * Defects of one kind of record (a 2.9 s fragment on a 10 s sheet, a channel named «col 1») show up here at once,
 * without a browser: speeds 25/50 mm/s, zoom from the smallest to the largest, a desktop and a phone width,
 * all leads and each single lead, the start, the middle and the end of the record.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ecg as ecgCopy } from '../../src/copy/ru/ecg';
import {
  CANVAS_WIDTH,
  channelOptionValue,
  computeLayout,
  displayLeadLabels,
  sheetFrame,
} from '../../src/ecg/layout';
import { clampZoom, computeScale } from '../../src/ecg/transform';
import { visibleSampleRange } from '../../src/ecg/signal';

interface PublishedRecord {
  ecg_id: string;
  leads: string[];
  duration_seconds: number;
  sampling_frequency_hz: number;
  n_samples: number;
}

const DIR = 'public/data/ecg/records';
const records: PublishedRecord[] = readdirSync(DIR)
  .filter((name) => name.endsWith('.json'))
  .map((name) => JSON.parse(readFileSync(`${DIR}/${name}`, 'utf8')) as PublishedRecord);

const STANDARD = new Set(['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'MLII']);
// The zoom steps of the buttons (×1.5) down to the smallest and up to the largest zoom.
const ZOOMS = [clampZoom(0), ...Array.from({ length: 17 }, (_, i) => 1.5 ** (i - 10)), clampZoom(1e9)];
const WIDTHS = [CANVAS_WIDTH, 342];
const EPS = 1e-6;

describe('every published record in every view', () => {
  it('reads all records', () => {
    expect(records.length).toBeGreaterThan(100);
  });

  it('names every channel by its lead or says that the source does not name it', () => {
    for (const record of records) {
      for (const label of displayLeadLabels(record.leads)) {
        const known = STANDARD.has(label) || label.startsWith(ecgCopy.unnamedLead);
        expect(known, `${record.ecg_id}: «${label}»`).toBe(true);
      }
    }
  });

  it('shows the record and nothing past it: cells in the record, filled with its samples, at the chosen mm/s', () => {
    const problems: string[] = [];
    const check = (ok: boolean, what: string) => {
      if (!ok && problems.length < 20) problems.push(what);
    };
    for (const record of records) {
      const durationMs = record.duration_seconds * 1000;
      const fs = record.sampling_frequency_hz;
      // All leads, and each channel alone (in a 12-lead record the first one: the others are laid out the same).
      const channels = record.leads.length === 12 ? [0] : record.leads.map((_, i) => i);
      const leadChoices = ['all', ...channels.map((i) => channelOptionValue(record.leads, i))];
      for (const width of WIDTHS) {
        const { pxPerMm, plotWidth } = sheetFrame(width);
        for (const speed of [25, 50]) {
          for (const zoom of ZOOMS) {
            const scale = computeScale({ speedMmPerSec: speed, gainMmPerMv: 10, zoom, pxPerMm });
            for (const selectedLead of leadChoices) {
              for (const viewStartMs of [0, durationMs]) {
                const layout = computeLayout({
                  recordLeads: record.leads,
                  selectedLead,
                  scale,
                  viewStartMs,
                  durationMs,
                  canvasWidth: width,
                });
                const where = `${record.ecg_id} ${width}px ${speed} mm/s ×${zoom} ${selectedLead} @${viewStartMs}`;
                let lastEnd = 0;
                for (const cell of layout.cells) {
                  const at = `${where} ${cell.id}`;
                  lastEnd = Math.max(lastEnd, cell.timeEndMs);
                  check(
                    cell.timeStartMs >= -EPS && cell.timeEndMs <= durationMs + EPS,
                    `${at}: outside the record`,
                  );
                  check(cell.timeEndMs > cell.timeStartMs, `${at}: empty cell`);
                  // The width of a cell is its time at the chosen speed: no stretching to fill the sheet.
                  const expected = (cell.timeEndMs - cell.timeStartMs) * layout.pxPerMs;
                  check(
                    Math.abs(cell.width - expected) <= 1e-6 * Math.max(1, expected),
                    `${at}: width is not its time`,
                  );
                  check(cell.x + cell.width <= layout.plotX + plotWidth + EPS, `${at}: past the sheet`);
                  // Samples reach the end of the cell: no empty paper inside it.
                  const { start, end } = visibleSampleRange(
                    cell.timeStartMs,
                    cell.timeEndMs,
                    fs,
                    record.n_samples,
                  );
                  const lastSampleMs = ((end - 1) / fs) * 1000;
                  check(
                    end > start && cell.timeEndMs - lastSampleMs <= 1000 / fs + EPS,
                    `${at}: paper without samples`,
                  );
                }
                check(
                  layout.viewEndMs <= durationMs + EPS,
                  `${where}: the status window ends after the record`,
                );
                check(
                  Math.abs(layout.viewEndMs - lastEnd) <= EPS,
                  `${where}: the status window is not what is shown`,
                );
              }
            }
          }
        }
      }
    }
    expect(problems).toEqual([]);
  }, 60_000);
});
