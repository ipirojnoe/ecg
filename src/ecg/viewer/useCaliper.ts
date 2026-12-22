import { useMemo, type Dispatch } from 'react';
import { isTimeVisibleInCell, timeToCellX, voltageToCellY, type EcgLayout, type PlotCell } from '../layout';
import { computeClickPoint, type CaliperState } from '../renderer';
import type { PlacedPoint, ViewerAction } from './useViewerState';

export interface CaliperHandle {
  index: number;
  /** Position in layout pixels. */
  x: number;
  y: number;
}

/** Point of the record under a position on the canvas; null outside the leads. */
export function pointAt(layout: EcgLayout, x: number, y: number): PlacedPoint | null {
  const hit = computeClickPoint(layout, x, y);
  if (!hit) return null;
  const { cell, timeMs, voltageMv } = hit;
  return { x, y, timeMs, voltageMv, lead: cell.lead, cellId: cell.id, leadIndex: cell.leadIndex };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function pointInCell(layout: EcgLayout, cell: PlotCell, x: number, y: number): PlacedPoint | null {
  // Half a pixel inside: on a shared border the neighbour would win.
  return pointAt(
    layout,
    clamp(x, cell.x + 0.5, cell.x + cell.width - 0.5),
    clamp(y, cell.y + 0.5, cell.y + cell.height - 0.5),
  );
}

/** Handles of a finished measurement. A point outside the visible window has none. */
export function caliperHandles(layout: EcgLayout, caliper: CaliperState | null): CaliperHandle[] {
  if (!caliper || caliper.points.length < 2) return [];
  return caliper.points.flatMap((point, index) => {
    const cell = layout.cells.find((c) => c.id === point.cellId);
    if (!cell || !isTimeVisibleInCell(cell, point.timeMs)) return [];
    const y = voltageToCellY(cell, point.voltageMv, layout.pxPerMv);
    return [
      {
        index,
        x: timeToCellX(cell, point.timeMs, layout.pxPerMs),
        y: clamp(y, cell.y, cell.y + cell.height),
      },
    ];
  });
}

/** Index of the nearest handle within the radius. */
export function handleAt(handles: CaliperHandle[], x: number, y: number, radius: number): number | null {
  let nearest: number | null = null;
  let best = radius;
  for (const handle of handles) {
    const distance = Math.hypot(handle.x - x, handle.y - y);
    if (distance > best) continue;
    best = distance;
    nearest = handle.index;
  }
  return nearest;
}

/** Placing and moving caliper points by positions on the canvas. */
export function useCaliper(
  layout: EcgLayout,
  caliper: CaliperState | null,
  dispatch: Dispatch<ViewerAction>,
) {
  const handles = useMemo(() => caliperHandles(layout, caliper), [layout, caliper]);
  return {
    handles,
    place(x: number, y: number) {
      const point = pointAt(layout, x, y);
      if (point) dispatch({ type: 'point', point });
    },
    /** The point stays in its lead even when the pointer leaves it. */
    move(index: number, x: number, y: number) {
      const cell = layout.cells.find((c) => c.id === caliper?.points[index]?.cellId);
      const point = cell && pointInCell(layout, cell, x, y);
      if (point) dispatch({ type: 'movePoint', index, point });
    },
  };
}
