import { describe, expect, it } from 'vitest';
import { CANVAS_WIDTH } from '../../src/ecg/layout';
import type { CaliperState } from '../../src/ecg/renderer';
import { viewGeometry } from '../../src/ecg/viewer/geometry';
import { loupePosition } from '../../src/ecg/viewer/Loupe';
import { caliperHandles, handleAt, pointAt } from '../../src/ecg/viewer/useCaliper';
import { initViewerState, type ViewerState } from '../../src/ecg/viewer/useViewerState';

const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const base = initViewerState({ durationMs: 10_000, speed: 25, gain: 10, focusMs: null });
const geometry = (
  over: Partial<ViewerState> = {},
  containerWidth = 330,
  calibrationPxPerMm: number | null = null,
  phone = false,
) =>
  viewGeometry({
    state: { ...base, fitWidth: false, ...over },
    recordLeads: LEADS,
    containerWidth,
    calibrationPxPerMm,
    phone,
  });

describe('view geometry', () => {
  it('the physical mode has a constant sheet, enlarged only by the screen calibration', () => {
    expect(geometry()).toMatchObject({ cssScale: 1, gridPxPerMm: 4, physicalMm: false });
    expect(geometry().layout.width).toBe(CANVAS_WIDTH);
    expect(geometry({}, 330, 5)).toMatchObject({ cssScale: 1.25, gridPxPerMm: 4, physicalMm: true });
    expect(geometry({ zoom: 1.5 }, 330, 5).physicalMm).toBe(false);
  });

  it('fit to width shows the same 10 s in the width of the container', () => {
    const fit = geometry({ fitWidth: true }, 330, 5);
    expect(fit.layout.width).toBe(330);
    expect(fit.layout.viewDurationMs).toBeCloseTo(10_000, 6);
    expect(fit).toMatchObject({ cssScale: 1, physicalMm: false });
    // 250 mm of paper take the whole plot.
    expect(fit.gridPxPerMm * 250).toBeCloseTo(fit.layout.plotWidth, 6);
    expect(geometry({ fitWidth: true }, 0).layout.width).toBe(CANVAS_WIDTH);
  });

  it('until the user chooses, only a sheet wider than its place is fitted', () => {
    const open = { fitWidth: null };
    expect(geometry(open, CANVAS_WIDTH - 1).layout.width).toBe(CANVAS_WIDTH - 1);
    expect(geometry(open, CANVAS_WIDTH + 300).layout.width).toBe(CANVAS_WIDTH);
    // The calibrated millimetre is kept, except on a phone.
    expect(geometry(open, 900, 5)).toMatchObject({ fitWidth: false, cssScale: 1.25, physicalMm: true });
    expect(geometry(open, 330, 5, true)).toMatchObject({ fitWidth: true, cssScale: 1 });
    expect(geometry({ fitWidth: false }, 330, null, true).layout.width).toBe(CANVAS_WIDTH);
  });

  it('a fitted sheet that happens to have the calibrated millimetre counts as physical', () => {
    expect(geometry({ fitWidth: true }, CANVAS_WIDTH, 4).physicalMm).toBe(true);
  });

  it('a moment and a voltage survive the way to pixels and back in both modes', () => {
    for (const fitWidth of [false, true]) {
      const { layout } = geometry({ fitWidth });
      const cell = layout.cells.find((c) => c.lead === 'V2')!;
      const placed = pointAt(layout, cell.x + 400 * layout.pxPerMs, cell.baselineY - 0.5 * layout.pxPerMv)!;
      expect(placed).toMatchObject({ lead: 'V2', cellId: cell.id, leadIndex: 7 });
      expect(placed.timeMs).toBeCloseTo(cell.timeStartMs + 400, 6);
      expect(placed.voltageMv).toBeCloseTo(0.5, 6);
    }
  });
});

describe('caliper handles', () => {
  const { layout } = geometry();
  const strip = layout.rhythmStripe!;
  const point = (timeMs: number, voltageMv = 0) => ({
    x: 0,
    y: 0,
    timeMs,
    voltageMv,
    lead: strip.lead,
    cellId: strip.id,
  });
  const caliper = (...points: ReturnType<typeof point>[]): CaliperState => ({
    tool: 'rr',
    points,
    result: null,
  });

  it('exist for both points of a finished measurement only', () => {
    expect(caliperHandles(layout, null)).toEqual([]);
    expect(caliperHandles(layout, caliper(point(1_000)))).toEqual([]);
    const handles = caliperHandles(layout, caliper(point(1_000), point(2_000)));
    expect(handles.map((h) => [h.index, h.x])).toEqual([
      [0, strip.x + 100],
      [1, strip.x + 200],
    ]);
  });

  it('stay inside their lead and disappear with a point out of the window', () => {
    const [high] = caliperHandles(layout, caliper(point(1_000, 99), point(2_000)));
    expect(high.y).toBe(strip.y);
    expect(caliperHandles(layout, caliper(point(1_000), point(12_000))).map((h) => h.index)).toEqual([0]);
  });

  it('the nearest one within reach is taken', () => {
    const handles = [
      { index: 0, x: 100, y: 50 },
      { index: 1, x: 110, y: 50 },
    ];
    expect(handleAt(handles, 108, 50, 22)).toBe(1);
    expect(handleAt(handles, 101, 50, 22)).toBe(0);
    expect(handleAt(handles, 140, 50, 22)).toBeNull();
  });
});

describe('loupe position', () => {
  it('is above the finger and inside the screen', () => {
    expect(loupePosition({ x: 195, y: 500 }, 390)).toEqual({ left: 105, top: 292 });
    expect(loupePosition({ x: 10, y: 500 }, 390).left).toBe(8);
    expect(loupePosition({ x: 385, y: 500 }, 390).left).toBe(202);
  });

  it('moves beside the finger at the top of the screen', () => {
    for (const x of [60, 195, 196, 330]) {
      const { left, top } = loupePosition({ x, y: 90 }, 390);
      expect(top).toBe(8);
      expect(x < left || x > left + 180, `finger at ${x}, loupe at ${left}`).toBe(true);
    }
  });
});
