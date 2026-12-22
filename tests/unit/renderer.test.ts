import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeClickPoint,
  recomputeCaliperResult,
  renderEcg,
  type CaliperState,
  type RenderInput,
  type UserMarker,
} from '../../src/ecg/renderer';
import { drawCaliper } from '../../src/ecg/renderer/calipers';
import { ECG_THEMES } from '../../src/ecg/theme';
import { computeScale } from '../../src/ecg/transform';
import { computeLayout } from '../../src/ecg/layout';
import { decodeSignal } from '../../src/ecg/signal';
import {
  AnnotationSchema,
  RecordSchema,
  type AnnotationDoc,
  type EcgRecord,
} from '../../src/medical/schemas';

const ROOT = process.cwd();
function load(id: string): {
  record: EcgRecord;
  signal: ReturnType<typeof decodeSignal>;
  ann: AnnotationDoc;
} {
  const record = RecordSchema.parse(
    JSON.parse(readFileSync(join(ROOT, 'public/data/ecg/records', `${id}.json`), 'utf8')),
  );
  const buf = readFileSync(join(ROOT, 'public/data/ecg', record.signal.file));
  const signal = decodeSignal(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), record);
  const ann = AnnotationSchema.parse(
    JSON.parse(readFileSync(join(ROOT, 'public/data/ecg/annotations', `${id}.json`), 'utf8')),
  );
  return { record, signal, ann };
}

function mockCtx() {
  const calls: Record<string, number> = {};
  const target: Record<string, unknown> = { canvas: {} };
  const ctx = new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop as string];
      return (..._args: unknown[]) => {
        calls[String(prop)] = (calls[String(prop)] ?? 0) + 1;
      };
    },
    set(obj, prop, value) {
      obj[prop as string] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

function baseInput(over: Partial<RenderInput> = {}): RenderInput {
  const { record, signal, ann } = load('ludb-1');
  const scale = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 1 });
  const layout = computeLayout({
    recordLeads: record.leads,
    selectedLead: 'all',
    scale,
    viewStartMs: 0,
    durationMs: 10000,
  });
  const { ctx } = mockCtx();
  return {
    ctx,
    layout,
    gridPxPerMm: 4,
    speedMmPerSec: 25,
    gainMmPerMv: 10,
    zoom: 1,
    record,
    signal,
    annotations: ann,
    showAnnotations: false,
    markers: [],
    caliper: null,
    theme: ECG_THEMES.light,
    ...over,
  };
}

describe('Canvas renderer and click/caliper mapping', () => {
  it('renders standard 12-lead overview and reports all leads + calibration pulse', () => {
    const input = baseInput();
    const summary = renderEcg(input);
    expect(summary.cellsDrawn).toBe(13);
    expect(summary.leadsDrawn).toHaveLength(13);
    expect(summary.leadsDrawn).toContain('ii');
    expect(summary.signalPointsDrawn).toBeGreaterThan(1000);
    expect(summary.calibrationPulseDrawn).toBe(true);
    expect(summary.annotationMarkersDrawn).toBe(0);
  });

  it('renders annotations, rhythm segments, markers and caliper overlays', () => {
    const ludb = load('ludb-1');
    const withAnn = baseInput({
      record: ludb.record,
      signal: ludb.signal,
      annotations: ludb.ann,
      showAnnotations: true,
    });
    const s1 = renderEcg(withAnn);
    expect(s1.annotationMarkersDrawn).toBeGreaterThan(0);

    const vfdb = load('vfdb-426');
    const scale = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 1 });
    const layoutV = computeLayout({
      recordLeads: vfdb.record.leads,
      selectedLead: 'all',
      scale,
      viewStartMs: 900000,
      durationMs: 2100000,
    });
    const s2 = renderEcg({
      ctx: mockCtx().ctx,
      layout: layoutV,
      gridPxPerMm: 4,
      speedMmPerSec: 25,
      gainMmPerMv: 10,
      zoom: 1,
      record: vfdb.record,
      signal: vfdb.signal,
      annotations: vfdb.ann,
      showAnnotations: true,
      markers: [],
      caliper: null,
      theme: ECG_THEMES.dark,
    });
    expect(s2.rhythmSegmentsDrawn).toBeGreaterThan(0);
    expect(s2.annotationMarkersDrawn).toBeGreaterThan(0);

    const cell = layoutV.cells[0];
    const markers: UserMarker[] = [
      { id: 'm1', lead: cell.lead, timeMs: layoutV.viewStartMs + 1000, voltageMv: 0.2 },
    ];
    const caliper: CaliperState = {
      tool: 'ruler',
      points: [
        { x: 0, y: 0, timeMs: layoutV.viewStartMs + 1000, voltageMv: 0, lead: cell.lead },
        { x: 0, y: 0, timeMs: layoutV.viewStartMs + 1800, voltageMv: 1, lead: cell.lead },
      ],
      result: null,
    };
    const recalculated = recomputeCaliperResult(caliper, layoutV);
    expect(recalculated?.result?.deltaMs).toBeCloseTo(800, 6);
    const s3 = renderEcg({
      ctx: mockCtx().ctx,
      layout: layoutV,
      gridPxPerMm: 4,
      speedMmPerSec: 25,
      gainMmPerMv: 10,
      zoom: 1,
      record: vfdb.record,
      signal: vfdb.signal,
      annotations: null,
      showAnnotations: false,
      markers,
      caliper: recalculated,
      theme: ECG_THEMES.light,
    });
    expect(s3.markersDrawn).toBeGreaterThan(0);
  });

  it('draws dense long-record views via min/max envelope', () => {
    const mit = load('mitbih-200');
    const scale = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 0.01 });
    const layout = computeLayout({
      recordLeads: mit.record.leads,
      selectedLead: 'all',
      scale,
      viewStartMs: 0,
      durationMs: 1800000,
    });
    const summary = renderEcg({
      ctx: mockCtx().ctx,
      layout,
      gridPxPerMm: 4 * 0.01,
      speedMmPerSec: 25,
      gainMmPerMv: 10,
      zoom: 0.01,
      record: mit.record,
      signal: mit.signal,
      annotations: mit.ann,
      showAnnotations: true,
      markers: [],
      caliper: null,
      theme: ECG_THEMES.light,
    });
    expect(summary.leadsDrawn.length).toBeGreaterThanOrEqual(2);
    expect(summary.signalPointsDrawn).toBeGreaterThan(100);
    expect(summary.annotationMarkersDrawn).toBeGreaterThan(0);
  });

  it('maps canvas clicks to cell/time/voltage and rejects outside clicks', () => {
    const input = baseInput();
    const cell = input.layout.cells.find((c) => c.lead === 'ii' && c.kind === 'lead')!;
    const click = computeClickPoint(input.layout, cell.x + 25, cell.baselineY - 20);
    expect(click).not.toBeNull();
    expect(click!.cell.lead).toBe('ii');
    expect(click!.timeMs).toBeCloseTo(cell.timeStartMs + 250, 6);
    expect(click!.voltageMv).toBeCloseTo(0.5, 6);
    expect(computeClickPoint(input.layout, 2, 2)).toBeNull();
    expect(recomputeCaliperResult(null, input.layout)).toBeNull();
  });

  it('handles single-lead layout and empty annotations gracefully', () => {
    const ludb = load('ludb-1');
    const scale = computeScale({ speedMmPerSec: 50, gainMmPerMv: 20, zoom: 2 });
    const layout = computeLayout({
      recordLeads: ludb.record.leads,
      selectedLead: 'II',
      scale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    const summary = renderEcg({
      ctx: mockCtx().ctx,
      layout,
      gridPxPerMm: 8,
      speedMmPerSec: 50,
      gainMmPerMv: 20,
      zoom: 2,
      record: ludb.record,
      signal: ludb.signal,
      annotations: null,
      showAnnotations: true,
      markers: [],
      caliper: null,
      theme: ECG_THEMES.light,
    });
    expect(summary.cellsDrawn).toBe(1);
    expect(summary.leadsDrawn).toEqual(['ii']);
  });
});

function recordingCtx() {
  const paths: { move: [number, number][]; line: [number, number][] }[] = [];
  const arcs: { x: number; y: number; r: number }[] = [];
  let current: { move: [number, number][]; line: [number, number][] } | null = null;
  const base: Record<string, unknown> = { canvas: {} };
  const ctx = new Proxy(base, {
    get(obj, prop) {
      if (prop in obj) return obj[prop as string];
      if (prop === 'beginPath')
        return () => {
          current = { move: [], line: [] };
          paths.push(current);
        };
      if (prop === 'moveTo') return (x: number, y: number) => current?.move.push([x, y]);
      if (prop === 'lineTo') return (x: number, y: number) => current?.line.push([x, y]);
      if (prop === 'arc') return (x: number, y: number, r: number) => arcs.push({ x, y, r });
      if (prop === 'measureText') return () => ({ width: 10 });
      return () => undefined;
    },
    set(obj, prop, value) {
      obj[prop as string] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, paths, arcs };
}

describe('Review regressions — channel identity, grid, calibration, caliper cells', () => {
  it('draws distinct vfdb-426 channels using leadIndex (channel 1 trace matches physicalByLead[1])', () => {
    const vfdb = load('vfdb-426');
    const scale = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 1 });
    const layout = computeLayout({
      recordLeads: vfdb.record.leads,
      selectedLead: 'all',
      scale,
      viewStartMs: 900000,
      durationMs: 2100000,
    });
    expect(layout.cells.map((c) => c.leadIndex)).toEqual([0, 1]);
    expect(layout.cells.map((c) => c.displayLabel)).toEqual([
      'Отведение не указано 1',
      'Отведение не указано 2',
    ]);
    const rec = recordingCtx();
    renderEcg({
      ctx: rec.ctx,
      layout,
      gridPxPerMm: 4,
      speedMmPerSec: 25,
      gainMmPerMv: 10,
      zoom: 1,
      record: vfdb.record,
      signal: vfdb.signal,
      annotations: null,
      showAnnotations: false,
      markers: [],
      caliper: null,
      theme: ECG_THEMES.light,
    });
    const tracePaths = rec.paths.filter((p) => p.line.length > 500);
    expect(tracePaths).toHaveLength(2);
    for (let cellIdx = 0; cellIdx < 2; cellIdx++) {
      const cell = layout.cells[cellIdx];
      const pts = [...tracePaths[cellIdx].move, ...tracePaths[cellIdx].line];
      const fs = vfdb.signal.sampleRateHz;
      const start = Math.round((cell.timeStartMs * fs) / 1000);
      const samples = vfdb.signal.physicalByLead[cell.leadIndex];
      expect(pts).toHaveLength(2500);
      expect(pts[0][1]).toBeCloseTo(cell.baselineY - samples[start] * layout.pxPerMv, 5);
      expect(pts[100][1]).toBeCloseTo(cell.baselineY - samples[start + 100] * layout.pxPerMv, 5);
    }
    // Sanity: the two raw channels genuinely differ, so matching both proves channel identity.
    expect(vfdb.signal.physicalByLead[0][0]).not.toBe(vfdb.signal.physicalByLead[1][0]);
  });

  it('keeps physical grid spacing at low zoom (no 2px clamp) and skips unresolvable grid', () => {
    const { record, signal, ann } = load('ludb-1');
    const lowScale = computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 0.444 });
    const layout = computeLayout({
      recordLeads: record.leads,
      selectedLead: 'all',
      scale: lowScale,
      viewStartMs: 0,
      durationMs: 10000,
    });
    const rec = recordingCtx();
    renderEcg({
      ctx: rec.ctx,
      layout,
      gridPxPerMm: 4 * 0.444,
      speedMmPerSec: 25,
      gainMmPerMv: 10,
      zoom: 0.444,
      record,
      signal,
      annotations: ann,
      showAnnotations: false,
      markers: [],
      caliper: null,
      theme: ECG_THEMES.light,
    });
    const cell = layout.cells[0];
    const verticalXs = rec.paths
      .filter(
        (p) =>
          p.move.length === 1 &&
          p.line.length === 1 &&
          Math.abs(p.move[0][0] - p.line[0][0]) < 1e-6 &&
          Math.abs(p.move[0][1] - cell.y) < 1e-6 &&
          Math.abs(p.line[0][1] - (cell.y + cell.height)) < 1e-6,
      )
      .map((p) => p.move[0][0])
      .filter((x) => x >= cell.x - 0.001 && x <= cell.x + cell.width + 0.001);
    expect(verticalXs.length).toBeGreaterThan(3);
    const spacing = verticalXs[1] - verticalXs[0];
    expect(spacing).toBeCloseTo(4 * 0.444 * 5, 6);
    expect(spacing).not.toBeCloseTo(2, 3);

    const tinyLayout = computeLayout({
      recordLeads: record.leads,
      selectedLead: 'all',
      scale: computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 0.01 }),
      viewStartMs: 0,
      durationMs: 10000,
    });
    const recTiny = recordingCtx();
    renderEcg({
      ctx: recTiny.ctx,
      layout: tinyLayout,
      gridPxPerMm: 4 * 0.01,
      speedMmPerSec: 25,
      gainMmPerMv: 10,
      zoom: 0.01,
      record,
      signal,
      annotations: null,
      showAnnotations: false,
      markers: [],
      caliper: null,
      theme: ECG_THEMES.light,
    });
    const tinyCell = tinyLayout.cells[0];
    const tinyGridLines = recTiny.paths.filter(
      (p) =>
        p.move.length === 1 &&
        p.line.length === 1 &&
        Math.abs(p.move[0][0] - p.line[0][0]) < 1e-6 &&
        Math.abs(p.move[0][1] - tinyCell.y) < 1e-6,
    );
    expect(tinyGridLines).toHaveLength(0);
  });

  it('does not draw or mislabel the calibration pulse when full-scale geometry does not fit', () => {
    const { record, signal, ann } = load('ludb-1');
    const high = computeScale({ speedMmPerSec: 50, gainMmPerMv: 20, zoom: 2 });
    const layout = computeLayout({
      recordLeads: record.leads,
      selectedLead: 'all',
      scale: high,
      viewStartMs: 0,
      durationMs: 10000,
    });
    expect(layout.calibration.fits).toBe(false);
    const summary = renderEcg({
      ctx: mockCtx().ctx,
      layout,
      gridPxPerMm: 4 * 2,
      speedMmPerSec: 50,
      gainMmPerMv: 20,
      zoom: 2,
      record,
      signal,
      annotations: ann,
      showAnnotations: false,
      markers: [],
      caliper: null,
      theme: ECG_THEMES.light,
    });
    expect(summary.calibrationPulseDrawn).toBe(false);
  });

  it('maps calipers to the clicked cell (rhythm stripe vs standard lead II) and rejects cross-cell amplitude', () => {
    const ludb = load('ludb-1');
    const input = baseInput({ record: ludb.record, signal: ludb.signal, annotations: null });
    const rhythm = input.layout.rhythmStripe!;
    expect(rhythm.kind).toBe('rhythm');
    const click = computeClickPoint(
      input.layout,
      rhythm.x + 1000 * input.layout.pxPerMs,
      rhythm.baselineY - 0.5 * input.layout.pxPerMv,
    );
    expect(click?.cell.id).toBe(rhythm.id);
    expect(click?.cell.kind).toBe('rhythm');
    const caliper: CaliperState = {
      tool: 'ruler',
      points: [
        {
          x: 0,
          y: 0,
          timeMs: click!.timeMs,
          voltageMv: click!.voltageMv,
          lead: click!.cell.lead,
          cellId: click!.cell.id,
        },
        {
          x: 0,
          y: 0,
          timeMs: click!.timeMs + 200,
          voltageMv: click!.voltageMv + 0.5,
          lead: click!.cell.lead,
          cellId: click!.cell.id,
        },
      ],
      result: null,
    };
    const rec = recordingCtx();
    const result = recomputeCaliperResult(caliper, input.layout);
    expect(result?.result?.deltaMs).toBeCloseTo(200, 6);
    renderEcg({
      ctx: rec.ctx,
      layout: input.layout,
      gridPxPerMm: 4,
      speedMmPerSec: 25,
      gainMmPerMv: 10,
      zoom: 1,
      record: ludb.record,
      signal: ludb.signal,
      annotations: null,
      showAnnotations: false,
      markers: [],
      caliper: result,
      theme: ECG_THEMES.light,
    });
    const caliperArcs = rec.arcs.filter((a) => a.r === 4);
    expect(caliperArcs).toHaveLength(2);
    const expectedY1 = rhythm.baselineY - click!.voltageMv * input.layout.pxPerMv;
    const expectedY2 = rhythm.baselineY - (click!.voltageMv + 0.5) * input.layout.pxPerMv;
    expect(caliperArcs[0].y).toBeCloseTo(expectedY1, 5);
    expect(caliperArcs[1].y).toBeCloseTo(expectedY2, 5);
    const cross = recomputeCaliperResult(
      {
        tool: 'amplitude',
        points: [{ ...caliper.points[0] }, { ...caliper.points[1], cellId: 'lead-II-1-0' }],
        result: null,
      },
      input.layout,
    );
    expect(cross?.result?.text).toContain('Ошибка');
  });

  it('draws the keyboard cursor on the trace of its lead and only inside the window', () => {
    const rec = recordingCtx();
    const { layout } = baseInput();
    const cell = layout.cells[0];
    const at = (timeMs: number) => ({ cellId: cell.id, timeMs, voltageMv: 0.5 });
    renderEcg(baseInput({ ctx: rec.ctx, cursor: at(cell.timeStartMs + 1000) }));
    const rings = rec.arcs.filter((a) => a.r === 5);
    expect(rings).toEqual([{ x: cell.x + 100, y: cell.baselineY - 20, r: 5 }]);
    const outside = recordingCtx();
    renderEcg(baseInput({ ctx: outside.ctx, cursor: at(cell.timeEndMs + 1000) }));
    expect(outside.arcs.filter((a) => a.r === 5)).toEqual([]);
  });

  it('frames the recommended lead in every cell that shows it', () => {
    const plain = mockCtx();
    renderEcg(baseInput({ ctx: plain.ctx }));
    const marked = mockCtx();
    renderEcg(baseInput({ ctx: marked.ctx, highlightLead: 'ii' }));
    // Lead II itself and the rhythm strip.
    expect(marked.calls.strokeRect - plain.calls.strokeRect).toBe(2);
  });
});

/** Records the clip rectangle under which every stroke is drawn. */
function clippingCtx() {
  type Rect = [number, number, number, number];
  const stack: (Rect | null)[] = [null];
  let lastRect: Rect | null = null;
  const strokes: (Rect | null)[] = [];
  const base: Record<string, unknown> = { canvas: {} };
  const ctx = new Proxy(base, {
    get(obj, prop) {
      if (prop in obj) return obj[prop as string];
      if (prop === 'save') return () => stack.push(stack[stack.length - 1]);
      if (prop === 'restore') return () => stack.pop();
      if (prop === 'rect') return (...r: Rect) => (lastRect = r);
      if (prop === 'clip') return () => (stack[stack.length - 1] = lastRect);
      if (prop === 'stroke') return () => strokes.push(stack[stack.length - 1]);
      return () => undefined;
    },
    set(obj, prop, value) {
      obj[prop as string] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, strokes };
}

describe('caliper lines stay in the cells of their points', () => {
  const { layout } = baseInput();
  const [first, second] = layout.cells;
  const rectOf = (cell: typeof first) => [cell.x, cell.y, cell.width, cell.height];
  const point = (cell: typeof first, timeMs: number) => ({
    x: 0,
    y: 0,
    timeMs,
    voltageMv: 0.5,
    lead: cell.lead,
    cellId: cell.id,
  });

  it('a point panned out of the window does not draw the line over the neighbouring lead', () => {
    const rec = clippingCtx();
    const points = [point(first, first.timeStartMs + 500), point(first, first.timeEndMs + 2000)];
    drawCaliper(rec.ctx, layout, { tool: 'ruler', points, result: null }, ECG_THEMES.light);
    expect(rec.strokes.length).toBeGreaterThan(0);
    for (const clip of rec.strokes) expect(clip).toEqual(rectOf(first));
  });

  it('points in two cells draw their lines only inside those cells', () => {
    const rec = clippingCtx();
    const points = [point(first, first.timeStartMs + 500), point(second, second.timeStartMs + 900)];
    drawCaliper(rec.ctx, layout, { tool: 'ruler', points, result: null }, ECG_THEMES.light);
    expect(rec.strokes.length).toBeGreaterThan(0);
    for (const clip of rec.strokes) expect([rectOf(first), rectOf(second)]).toContainEqual(clip);
  });
});
