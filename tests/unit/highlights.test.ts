import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { caseEvidence } from '../../src/case/evidence';
import { findInterval } from '../../src/ecg/evidence';
import { computeLayout } from '../../src/ecg/layout';
import { evidenceRects } from '../../src/ecg/renderer/highlights';
import { computeScale } from '../../src/ecg/transform';
import { fieldInterval, gradedFields, taskInterval } from '../../src/education/protocol';
import { AnnotationSchema, CaseSchema, RecordSchema } from '../../src/medical/schemas';

// Task T5.5 and invariant S-04: the highlight comes from the annotation and the layout, never from a drawn rectangle.
const DATA = join(__dirname, '..', '..', 'public', 'data');
const read = (path: string): unknown => JSON.parse(readFileSync(join(DATA, path), 'utf8'));
const annotationsOf = (ecgId: string) => {
  const path = `ecg/annotations/${ecgId}.json`;
  return existsSync(join(DATA, path)) ? AnnotationSchema.parse(read(path)) : null;
};
const record = RecordSchema.parse(read('ecg/records/ludb-1.json'));
const annotations = annotationsOf('ludb-1')!;
const layoutOf = (selectedLead: string, zoom = 1, viewStartMs = 0) =>
  computeLayout({
    recordLeads: record.leads,
    selectedLead,
    scale: computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom }),
    viewStartMs,
    durationMs: record.duration_seconds * 1000,
  });

describe('highlight of an interval', () => {
  const beat = annotations.beats.find((b) => b.lead === 'ii' && b.qrs?.onset_ms != null)!;
  const startMs = beat.qrs!.onset_ms!;
  const endMs = beat.qrs!.offset_ms!;

  it.each([
    ['single lead', 'ii', 1],
    ['single lead, zoomed', 'ii', 4],
    ['twelve leads', 'all', 1],
  ])('covers exactly the lead and the interval: %s', (_name, lead, zoom) => {
    const layout = layoutOf(lead, zoom, zoom > 1 ? startMs - 500 : 0);
    const rects = evidenceRects(layout, { lead: 'II', startMs, endMs });
    expect(rects.length).toBeGreaterThan(0);
    for (const rect of rects) {
      const cell = layout.cells.find((c) => c.y === rect.y && rect.x >= c.x && rect.x <= c.x + c.width)!;
      expect(cell.lead.toLowerCase()).toBe('ii');
      expect(rect.height).toBe(cell.height);
      const timeAt = (x: number) => cell.timeStartMs + (x - cell.x) / layout.pxPerMs;
      expect(timeAt(rect.x)).toBeCloseTo(startMs, 6);
      expect(timeAt(rect.x + rect.width)).toBeCloseTo(endMs, 6);
    }
  });

  it('shows nothing when a part of the interval is off the screen or the lead is not drawn', () => {
    const cutAt = (startMs + endMs) / 2;
    expect(evidenceRects(layoutOf('ii', 4, cutAt), { lead: 'ii', startMs, endMs })).toEqual([]);
    expect(evidenceRects(layoutOf('v1'), { lead: 'ii', startMs, endMs })).toEqual([]);
  });

  it('finds the interval nearest to the reference beat, and none when the length differs', () => {
    const at = { lead: 'ii', timeMs: startMs };
    expect(findInterval(annotations, 'qrs', endMs - startMs, at)).toEqual({ startMs, endMs });
    expect(findInterval(annotations, 'qrs', endMs - startMs + 500, at)).toBeNull();
  });
});

describe('evidence of the cases', () => {
  const cases = readdirSync(join(DATA, 'cases'))
    .filter((name) => name.startsWith('case-'))
    .map((name) => CaseSchema.parse(read(`cases/${name}`)));

  it('every interval with a manual reference has its place in the annotation', () => {
    let checked = 0;
    for (const caseDoc of cases) {
      const found = caseEvidence(caseDoc, annotationsOf(caseDoc.ecg_id));
      const references = [
        ...caseDoc.tasks.map((t) => ({ id: t.task_id, kind: taskInterval(t), value: t.answer?.value })),
        ...gradedFields(caseDoc.protocol)
          .filter(({ field }) => field.input === 'number' && field.reference?.unit === 'ms')
          .map(({ field: f }) => ({
            id: f.field_id,
            kind: fieldInterval(f.field_id),
            value: f.reference?.value,
          })),
      ].filter((reference) => reference.kind !== null);
      for (const { id, value } of references) {
        const place = found.get(id);
        expect(place, `${caseDoc.case_id} ${id}`).toBeDefined();
        expect(Math.abs(place!.endMs - place!.startMs - value!)).toBeLessThanOrEqual(1);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('a record without manual annotation has nothing to show', () => {
    const labelsOnly = cases.find((c) => c.dataset_id === 'ptb-xl')!;
    expect(caseEvidence(labelsOnly, annotationsOf(labelsOnly.ecg_id)).size).toBe(0);
    expect(caseEvidence(labelsOnly, null).size).toBe(0);
  });
});
