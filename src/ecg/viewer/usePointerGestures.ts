import { useRef, useState, type Dispatch, type PointerEvent as ReactPointerEvent } from 'react';
import type { EcgLayout } from '../layout';
import { handleAt, type useCaliper } from './useCaliper';
import type { ViewerAction, ViewerState } from './useViewerState';

/** Movement in CSS pixels that turns a press into a drag. */
const DRAG_PX = 4;
/** How far from a caliper handle it can be grabbed, in CSS pixels. */
const GRAB_PX = { mouse: 10, touch: 22 };

interface Point {
  x: number;
  y: number;
}

/** Place of the loupe: the finger on the screen and the same place in the layout. */
export interface LoupeTarget {
  client: Point;
  layout: Point;
}

interface Press {
  kind: 'press';
  pointerId: number;
  start: Point;
  startMs: number;
  startScroll: number;
  handle: number | null;
  touch: boolean;
  moved: boolean;
}

interface Pinch {
  kind: 'pinch';
  distance: number;
  zoom: number;
  /** Moment of the record between the fingers: it stays between them. */
  timeMs: number;
}

/** 'idle' also covers the rest of a pinch: the last finger must not place a point. */
type Gesture = Press | Pinch | { kind: 'idle' };

const IDLE: Gesture = { kind: 'idle' };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

interface PointerGesturesInput {
  layout: EcgLayout;
  /** CSS pixels per pixel of the layout. */
  cssScale: number;
  state: ViewerState;
  caliper: ReturnType<typeof useCaliper>;
  scroller: HTMLElement | null;
  dispatch: Dispatch<ViewerAction>;
}

/**
 * Mouse, pen and touch on the canvas: drag pans, two fingers zoom, a click or the end of a touch places a point,
 * a handle of a finished measurement can be dragged. While a finger measures, `loupe` tells where it is.
 */
export function usePointerGestures(input: PointerGesturesInput) {
  const { layout, cssScale, state, caliper, scroller, dispatch } = input;
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture>(IDLE);
  const [loupe, setLoupe] = useState<LoupeTarget | null>(null);
  const measuring = state.tool !== 'pan';

  const toLayout = (canvas: Element, p: Point): Point => {
    const rect = canvas.getBoundingClientRect();
    return { x: (p.x - rect.left) / cssScale, y: (p.y - rect.top) / cssScale };
  };
  const showLoupe = (canvas: Element, client: Point) =>
    setLoupe({ client, layout: toLayout(canvas, client) });
  /** Leads of the 12-lead layout show consecutive parts of the window, so time runs evenly over the whole plot. */
  const share = (x: number) => (x - layout.plotX) / layout.plotWidth;

  const startPress = (e: ReactPointerEvent, client: Point) => {
    const touch = e.pointerType !== 'mouse';
    const at = toLayout(e.currentTarget, client);
    const radius = GRAB_PX[touch ? 'touch' : 'mouse'] / cssScale;
    gesture.current = {
      kind: 'press',
      pointerId: e.pointerId,
      start: client,
      startMs: layout.viewStartMs,
      startScroll: scroller?.scrollLeft ?? 0,
      handle: handleAt(caliper.handles, at.x, at.y, radius),
      touch,
      moved: false,
    };
    if (touch && measuring) showLoupe(e.currentTarget, client);
  };
  const startPinch = (canvas: Element) => {
    const [a, b] = [...pointers.current.values()];
    const center = toLayout(canvas, middle(a, b));
    gesture.current = {
      kind: 'pinch',
      distance: Math.max(1, distance(a, b)),
      zoom: state.zoom,
      timeMs: layout.viewStartMs + share(center.x) * layout.viewDurationMs,
    };
    setLoupe(null);
  };
  const pinch = (canvas: Element, from: Pinch) => {
    const [a, b] = [...pointers.current.values()];
    const zoom = (from.zoom * distance(a, b)) / from.distance;
    const anchor = { timeMs: from.timeMs, share: share(toLayout(canvas, middle(a, b)).x) };
    dispatch({ type: 'zoom', zoom, anchor });
  };
  const pan = (press: Press, client: Point) => {
    const dx = client.x - press.start.x;
    if (layout.viewDurationMs < state.durationMs - 1)
      dispatch({ type: 'panTo', startMs: press.startMs - dx / cssScale / layout.pxPerMs });
    // The whole record is in the window but the sheet is wider than the screen: move the sheet.
    else if (scroller) scroller.scrollLeft = press.startScroll - dx;
  };
  const stop = () => {
    gesture.current = IDLE;
    setLoupe(null);
  };

  return {
    loupe,
    handlers: {
      onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const client = { x: e.clientX, y: e.clientY };
        pointers.current.set(e.pointerId, client);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // The pointer is already gone; its 'up' event still arrives.
        }
        if (pointers.current.size === 1) startPress(e, client);
        else if (pointers.current.size === 2) startPinch(e.currentTarget);
      },
      onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
        if (!pointers.current.has(e.pointerId)) return;
        const client = { x: e.clientX, y: e.clientY };
        pointers.current.set(e.pointerId, client);
        const now = gesture.current;
        if (now.kind === 'pinch' && pointers.current.size === 2) return pinch(e.currentTarget, now);
        if (now.kind !== 'press' || now.pointerId !== e.pointerId) return;
        if (distance(client, now.start) > DRAG_PX) now.moved = true;
        if (now.touch && measuring) showLoupe(e.currentTarget, client);
        if (!now.moved) return;
        if (!measuring) pan(now, client);
        else if (now.handle !== null) {
          const at = toLayout(e.currentTarget, client);
          caliper.move(now.handle, at.x, at.y);
        }
      },
      onPointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
        if (!pointers.current.delete(e.pointerId)) return;
        const now = gesture.current;
        stop();
        if (now.kind !== 'press' || now.pointerId !== e.pointerId || !measuring) return;
        // A finger places the point where it leaves the screen; a mouse drag places nothing.
        if (now.moved && (now.handle !== null || !now.touch)) return;
        const at = toLayout(e.currentTarget, { x: e.clientX, y: e.clientY });
        caliper.place(at.x, at.y);
      },
      onPointerCancel(e: ReactPointerEvent<HTMLCanvasElement>) {
        pointers.current.delete(e.pointerId);
        stop();
      },
    },
  };
}
