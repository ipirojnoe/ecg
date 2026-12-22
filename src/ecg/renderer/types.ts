import type { AnnotationDoc, EcgRecord } from '../../medical/schemas';
import type { EcgLayout } from '../layout';
import type { CaliperPoint, MeasurementResult, MeasurementTool } from '../measurements';
import type { DecodedSignal } from '../signal';
import type { EcgTheme } from '../theme';

export interface UserMarker {
  id: string;
  lead: string;
  timeMs: number;
  voltageMv: number;
  cellId?: string;
  leadIndex?: number;
}

/** Cursor of the keyboard caliper: a moment of one lead; it stands on the trace. */
export interface CursorState {
  cellId: string;
  timeMs: number;
  voltageMv: number;
}

export interface CaliperState {
  tool: MeasurementTool;
  points: CaliperPoint[];
  result: MeasurementResult | null;
}

export interface RenderInput {
  ctx: CanvasRenderingContext2D;
  layout: EcgLayout;
  gridPxPerMm: number;
  speedMmPerSec: number;
  gainMmPerMv: number;
  zoom: number;
  record: EcgRecord;
  signal: DecodedSignal;
  annotations?: AnnotationDoc | null;
  showAnnotations: boolean;
  markers: UserMarker[];
  caliper: CaliperState | null;
  cursor?: CursorState | null;
  /** Lead name of the record to mark as recommended for the measurement. */
  highlightLead?: string | null;
  theme: EcgTheme;
  /** Thickness of the grid and the traces; the loupe magnifies the record but not its lines. */
  lineScale?: number;
}

export interface RenderSummary {
  leadsDrawn: string[];
  signalPointsDrawn: number;
  annotationMarkersDrawn: number;
  rhythmSegmentsDrawn: number;
  markersDrawn: number;
  calibrationPulseDrawn: boolean;
  cellsDrawn: number;
}
