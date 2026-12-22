import { describe, expect, it } from 'vitest';
import type { MeasurementTool } from '../../src/ecg/measurements';
import {
  initViewerState,
  viewerReducer,
  windowMs,
  type PlacedPoint,
  type ViewerAction,
  type ViewerState,
} from '../../src/ecg/viewer/useViewerState';

const LONG = 1_800_000;
const open = (over: Partial<Parameters<typeof initViewerState>[0]> = {}) =>
  initViewerState({ durationMs: 10_000, speed: 25, gain: 10, focusMs: null, ...over });
const run = (state: ViewerState, ...actions: ViewerAction[]) => actions.reduce(viewerReducer, state);
const point = (timeMs: number, over: Partial<PlacedPoint> = {}): PlacedPoint => ({
  x: 0,
  y: 0,
  timeMs,
  voltageMv: 0,
  lead: 'II',
  cellId: 'rhythm-1',
  leadIndex: 1,
  ...over,
});
const place = (timeMs: number, over?: Partial<PlacedPoint>): ViewerAction => ({
  type: 'point',
  point: point(timeMs, over),
});
const tool = (name: MeasurementTool): ViewerAction => ({ type: 'tool', tool: name });

describe('viewer state: scale and window', () => {
  it('opens with all leads at zoom 1; a long record is centred on the reference beat', () => {
    expect(open()).toMatchObject({ lead: 'all', zoom: 1, viewStartMs: 0, tool: 'pan', caliper: null });
    expect(open({ durationMs: LONG, focusMs: 900_000 }).viewStartMs).toBe(895_000);
    expect(open({ durationMs: LONG, focusMs: 1_000 }).viewStartMs).toBe(0);
    // A 10 s record is shown whole, wherever its reference beat is.
    expect(open({ focusMs: 9_000 }).viewStartMs).toBe(0);
  });

  it('speed and zoom set the length of the window, gain does not', () => {
    expect(windowMs(open())).toBe(10_000);
    expect(windowMs(run(open(), { type: 'speed', speed: 50 }))).toBe(5_000);
    expect(windowMs(run(open(), { type: 'gain', gain: 20 }))).toBe(10_000);
    expect(windowMs(run(open(), { type: 'zoom', zoom: 4 }))).toBe(2_500);
  });

  it('a slower speed brings the window back inside the record', () => {
    const atEnd = run(open({ speed: 50 }), { type: 'panTo', startMs: 5_000 });
    expect(atEnd.viewStartMs).toBe(5_000);
    expect(run(atEnd, { type: 'speed', speed: 25 }).viewStartMs).toBe(0);
  });

  it('an interval to show opens its lead with the interval in the middle of the window', () => {
    const measuring = run(open({ durationMs: LONG }), tool('rr'), place(1_000), place(1_800));
    const shown = run(measuring, { type: 'showInterval', lead: 'ii', startMs: 60_000, endMs: 60_400 });
    expect(shown).toMatchObject({ lead: 'ii', zoom: 1, viewStartMs: 55_200, caliper: null });
    // A zoomed window becomes wide enough for the whole interval.
    const zoomed = run(open({ durationMs: LONG }), { type: 'zoom', zoom: 16 });
    const wide = run(zoomed, { type: 'showInterval', lead: 'ii', startMs: 60_000, endMs: 62_000 });
    expect(windowMs(wide)).toBeCloseTo(3_000, 6);
    expect(wide.viewStartMs).toBeCloseTo(59_500, 6);
    // At the start of the record the window stays inside it.
    expect(run(zoomed, { type: 'showInterval', lead: 'ii', startMs: 100, endMs: 200 }).viewStartMs).toBe(0);
  });

  it('zoom stays within its limits and steps by 1.5', () => {
    expect(run(open(), { type: 'zoom', zoom: 1_000 }).zoom).toBe(16);
    expect(run(open(), { type: 'zoom', zoom: 0 }).zoom).toBe(0.001);
    const stepped = run(open(), { type: 'zoomStep', direction: 1 });
    expect(stepped.zoom).toBe(1.5);
    expect(run(stepped, { type: 'zoomStep', direction: -1 }).zoom).toBeCloseTo(1, 12);
  });

  it('zoom with an anchor keeps its moment at the same place of the window', () => {
    const state = run(open({ durationMs: LONG }), { type: 'panTo', startMs: 100_000 });
    const next = run(state, { type: 'zoom', zoom: 2, anchor: { timeMs: 104_000, share: 0.4 } });
    expect(next.viewStartMs + 0.4 * windowMs(next)).toBeCloseTo(104_000, 6);
  });

  it('pan never leaves the record', () => {
    const state = open({ durationMs: LONG });
    expect(run(state, { type: 'panBy', deltaMs: -5_000 }).viewStartMs).toBe(0);
    expect(run(state, { type: 'panBy', deltaMs: 5_000 }).viewStartMs).toBe(5_000);
    expect(run(state, { type: 'panTo', startMs: 2 * LONG }).viewStartMs).toBe(LONG - 10_000);
    expect(run(open(), { type: 'panBy', deltaMs: 1_000 }).viewStartMs).toBe(0);
  });

  it('the whole record fits into one window at any speed', () => {
    const state = run(open({ durationMs: LONG, speed: 50 }), { type: 'panTo', startMs: 9_000 });
    const whole = run(state, { type: 'wholeRecord' });
    expect(whole.viewStartMs).toBe(0);
    expect(windowMs(whole)).toBeCloseTo(LONG, 6);
    expect(run(open({ speed: 50 }), { type: 'wholeRecord' }).zoom).toBeCloseTo(0.5, 12);
  });

  it('switches fit to width, annotations and help', () => {
    const state = run(open(), { type: 'fitWidth', on: true }, { type: 'annotations' }, { type: 'help' });
    expect(state).toMatchObject({ fitWidth: true, annotations: true, help: true });
    expect(run(state, { type: 'help', open: false }).help).toBe(false);
    expect(run(state, { type: 'fitWidth', on: false }).fitWidth).toBe(false);
  });
});

describe('viewer state: calipers and markers', () => {
  it('two points give a measurement; the third starts a new one', () => {
    const one = run(open(), tool('rr'), place(1_000));
    expect(one.caliper).toMatchObject({ tool: 'rr', result: null });
    const two = run(one, place(1_800));
    expect(two.caliper?.result).toMatchObject({ deltaMs: 800, heartRateBpm: 75 });
    expect(two.announce).toBe('caliper');
    const three = run(two, place(3_000));
    expect(three.caliper?.points).toHaveLength(1);
    expect(three.caliper?.result).toBeNull();
  });

  it('another tool drops an unfinished caliper and the cursor; the same tool changes nothing', () => {
    const cursor = { cellId: 'rhythm-1', timeMs: 1_000, voltageMv: 0 };
    const started = run(open(), tool('rr'), { type: 'cursor', cursor }, place(1_000));
    expect(run(started, tool('rr'))).toBe(started);
    expect(run(started, tool('qt'))).toMatchObject({ tool: 'qt', caliper: null, cursor: null });
  });

  it('another lead drops the caliper; pan, zoom, gain and fit to width keep the measurement', () => {
    const measured = run(open({ durationMs: LONG }), tool('qt'), place(1_000), place(1_400));
    const moved = run(
      measured,
      { type: 'zoomStep', direction: 1 },
      { type: 'panBy', deltaMs: 500 },
      { type: 'gain', gain: 5 },
      { type: 'speed', speed: 50 },
      { type: 'fitWidth', on: true },
    );
    expect(moved.caliper).toBe(measured.caliper);
    expect(run(measured, { type: 'lead', lead: 'V1' })).toMatchObject({ lead: 'V1', caliper: null });
    expect(run(measured, { type: 'clearCaliper' }).caliper).toBeNull();
  });

  it('a dragged handle recomputes the result', () => {
    const measured = run(open(), tool('qrs'), place(1_000), place(1_100));
    const moved = run(measured, { type: 'movePoint', index: 1, point: point(1_090) });
    expect(moved.caliper?.result?.deltaMs).toBe(90);
    expect(run(measured, { type: 'movePoint', index: 2, point: point(5) })).toBe(measured);
    expect(run(open(), { type: 'movePoint', index: 0, point: point(5) }).caliper).toBeNull();
  });

  it('points do nothing in the pan tool and become markers in the marker tool', () => {
    expect(run(open(), place(100)).caliper).toBeNull();
    const marked = run(open(), tool('marker'), place(100), place(200));
    expect(marked.caliper).toBeNull();
    expect(marked.markers.map((m) => [m.id, m.timeMs, m.leadIndex])).toEqual([
      ['m1', 100, 1],
      ['m2', 200, 1],
    ]);
    // A number is never reused: a deleted marker must not give its test id and key to a new one.
    const renumbered = run(marked, { type: 'deleteMarker', id: 'm2' }, place(300));
    expect(renumbered.markers.map((m) => m.id)).toEqual(['m1', 'm3']);
    expect(run(renumbered, { type: 'clearMarkers' }).markers).toEqual([]);
  });
});
