import { useCallback, useReducer, type Dispatch } from 'react';
import { SHEET_MM } from '../layout';
import { computeMeasurement, type CaliperPoint, type MeasurementTool } from '../measurements';
import type { CaliperState, CursorState, UserMarker } from '../renderer';
import { clampViewStart, clampZoom, type Gain, type Speed } from '../transform';

/** A caliper point together with the source channel it was placed on. */
export interface PlacedPoint extends CaliperPoint {
  leadIndex: number;
}

export interface ViewerState {
  readonly durationMs: number;
  speed: Speed;
  gain: Gain;
  zoom: number;
  /** 'all', a lead name or 'channel:<index>' (see `channelOptionValue`). */
  lead: string;
  viewStartMs: number;
  /** The sheet takes the width of the screen instead of its physical size. Null until the user chooses. */
  fitWidth: boolean | null;
  tool: MeasurementTool;
  caliper: CaliperState | null;
  cursor: CursorState | null;
  markers: UserMarker[];
  markersCreated: number;
  /** The manual annotations are drawn. The answer turns them on, a new attempt off; the button works in between. */
  annotations: boolean;
  /** `revealAnswers` the state already follows: only a change of it turns the annotations on or off. */
  revealed: boolean;
  help: boolean;
  /** What a screen reader should hear about: the cursor or the measurement. */
  announce: 'cursor' | 'caliper' | null;
}

export interface ViewerInit {
  durationMs: number;
  speed: Speed;
  gain: Gain;
  /** Moment to show in the middle of the first window of a long record. */
  focusMs: number | null;
  /** The answers are shown: the annotations open turned on. */
  revealAnswers?: boolean;
}

/** Speed and gain that several viewers have in common: two ECGs are compared on the same paper. */
export interface SharedScale {
  speed: Speed;
  gain: Gain;
  onChange: (change: { speed?: Speed; gain?: Gain }) => void;
}

export type ViewerAction =
  | { type: 'speed'; speed: Speed }
  | { type: 'gain'; gain: Gain }
  /** `anchor` keeps a moment at the given share (0–1) of the window: the point between two fingers. */
  | { type: 'zoom'; zoom: number; anchor?: { timeMs: number; share: number } }
  | { type: 'zoomStep'; direction: 1 | -1 }
  | { type: 'wholeRecord' }
  | { type: 'panTo'; startMs: number }
  | { type: 'panBy'; deltaMs: number }
  | { type: 'lead'; lead: string }
  | { type: 'fitWidth'; on: boolean }
  | { type: 'tool'; tool: MeasurementTool }
  | { type: 'point'; point: PlacedPoint }
  | { type: 'movePoint'; index: number; point: PlacedPoint }
  | { type: 'clearCaliper' }
  | { type: 'cursor'; cursor: CursorState; startMs?: number }
  /** Opens one lead with the interval in the middle of the window. */
  | { type: 'showInterval'; lead: string; startMs: number; endMs: number }
  | { type: 'deleteMarker'; id: string }
  | { type: 'clearMarkers' }
  | { type: 'annotations' }
  | { type: 'reveal'; on: boolean }
  | { type: 'help'; open?: boolean };

const ZOOM_STEP = 1.5;

/** Length of the visible window: the sheet is always 250 mm wide, whatever its size in pixels. */
export function windowMs(state: Pick<ViewerState, 'speed' | 'zoom'>): number {
  return (SHEET_MM * 1000) / (state.speed * state.zoom);
}

/** The same state with the window inside the record. */
function withStart(state: ViewerState, startMs: number): ViewerState {
  return { ...state, viewStartMs: clampViewStart(startMs, windowMs(state), state.durationMs) };
}

export function initViewerState(init: ViewerInit): ViewerState {
  const { focusMs, revealAnswers = false, ...view } = init;
  const state: ViewerState = {
    ...view,
    zoom: 1,
    fitWidth: null,
    lead: 'all',
    viewStartMs: 0,
    tool: 'pan',
    caliper: null,
    cursor: null,
    markers: [],
    markersCreated: 0,
    annotations: revealAnswers,
    revealed: revealAnswers,
    help: false,
    announce: null,
  };
  return focusMs === null ? state : withStart(state, focusMs - windowMs(state) / 2);
}

function placePoint(state: ViewerState, point: PlacedPoint): ViewerState {
  const { tool, caliper } = state;
  if (tool === 'pan') return state;
  if (tool === 'marker') {
    const { lead, leadIndex, timeMs, voltageMv, cellId } = point;
    const count = state.markersCreated + 1;
    const marker: UserMarker = { id: `m${count}`, lead, leadIndex, timeMs, voltageMv, cellId };
    return { ...state, markers: [...state.markers, marker], markersCreated: count };
  }
  const points = caliper?.points.length === 1 ? [...caliper.points, point] : [point];
  return {
    ...state,
    caliper: { tool, points, result: computeMeasurement(tool, points) },
    announce: 'caliper',
  };
}

function movePoint(state: ViewerState, index: number, point: PlacedPoint): ViewerState {
  const { caliper } = state;
  if (!caliper || index >= caliper.points.length) return state;
  const points = caliper.points.map((p, i) => (i === index ? point : p));
  return {
    ...state,
    caliper: { ...caliper, points, result: computeMeasurement(caliper.tool, points) },
    announce: 'caliper',
  };
}

export function viewerReducer(state: ViewerState, action: ViewerAction): ViewerState {
  switch (action.type) {
    case 'speed':
      return withStart({ ...state, speed: action.speed }, state.viewStartMs);
    case 'gain':
      return { ...state, gain: action.gain };
    case 'zoom': {
      const next = { ...state, zoom: clampZoom(action.zoom) };
      const { anchor } = action;
      return withStart(next, anchor ? anchor.timeMs - anchor.share * windowMs(next) : state.viewStartMs);
    }
    case 'zoomStep': {
      const zoom = action.direction > 0 ? state.zoom * ZOOM_STEP : state.zoom / ZOOM_STEP;
      return viewerReducer(state, { type: 'zoom', zoom });
    }
    case 'wholeRecord':
      return {
        ...state,
        zoom: clampZoom(windowMs({ ...state, zoom: 1 }) / state.durationMs),
        viewStartMs: 0,
      };
    case 'panTo':
      return withStart(state, action.startMs);
    case 'panBy':
      return withStart(state, state.viewStartMs + action.deltaMs);
    case 'lead':
      return { ...state, lead: action.lead, caliper: null, cursor: null, announce: null };
    case 'fitWidth':
      return { ...state, fitWidth: action.on };
    case 'tool':
      if (action.tool === state.tool) return state;
      return { ...state, tool: action.tool, caliper: null, cursor: null, announce: null };
    case 'point':
      return placePoint(state, action.point);
    case 'movePoint':
      return movePoint(state, action.index, action.point);
    case 'clearCaliper':
      return { ...state, caliper: null, announce: null };
    case 'cursor':
      return {
        ...withStart(state, action.startMs ?? state.viewStartMs),
        cursor: action.cursor,
        announce: 'cursor',
      };
    case 'showInterval': {
      const { lead, startMs, endMs } = action;
      const widest = windowMs({ ...state, zoom: 1 }) / ((endMs - startMs) * 1.5);
      const next = { ...state, lead, zoom: clampZoom(Math.min(state.zoom, widest)), cursor: null };
      return withStart({ ...next, caliper: null, announce: null }, (startMs + endMs - windowMs(next)) / 2);
    }
    case 'deleteMarker':
      return { ...state, markers: state.markers.filter((m) => m.id !== action.id) };
    case 'clearMarkers':
      return { ...state, markers: [] };
    case 'annotations':
      return { ...state, annotations: !state.annotations };
    case 'reveal':
      return { ...state, annotations: action.on, revealed: action.on };
    case 'help':
      return { ...state, help: action.open ?? !state.help };
  }
}

/** State of one opened record: scale, window, tool, caliper, markers. All transitions are in `viewerReducer`. */
export function useViewerState(
  init: () => ViewerInit,
  shared: SharedScale | null,
  revealAnswers = false,
): [ViewerState, Dispatch<ViewerAction>] {
  const [state, dispatch] = useReducer(viewerReducer, undefined, () =>
    initViewerState({ ...init(), revealAnswers }),
  );
  // A submitted answer shows the annotations, a new attempt hides them; the user may change it in between.
  if (revealAnswers !== state.revealed) dispatch({ type: 'reveal', on: revealAnswers });
  // The shared scale is taken over while rendering: no frame is drawn with the old one.
  if (shared && shared.speed !== state.speed) dispatch({ type: 'speed', speed: shared.speed });
  if (shared && shared.gain !== state.gain) dispatch({ type: 'gain', gain: shared.gain });

  const onChange = shared?.onChange;
  const send = useCallback(
    (action: ViewerAction) => {
      if (onChange && action.type === 'speed') onChange({ speed: action.speed });
      else if (onChange && action.type === 'gain') onChange({ gain: action.gain });
      else dispatch(action);
    },
    [onChange],
  );
  return [state, send];
}
