import type { AnnotationBeat, AnnotationDoc } from '../medical/schemas';
import { resolveRecordLead } from './layout';

/** Interval that a calliper tool measures. */
export type IntervalKind = 'rr' | 'pr' | 'qrs' | 'qt';

/** Place on the record that proves a reference value. */
export interface EcgEvidence {
  lead: string;
  startMs: number;
  endMs: number;
  label: string;
}

/** The reference values are rounded to whole samples, the annotations are not. */
const ROUNDING_MS = 1;

type Span = [startMs: number | null | undefined, endMs: number | null | undefined];

const peakMs = (beat: AnnotationBeat) => beat.r_peak_time_ms ?? beat.time_ms ?? beat.qrs?.peak_ms;

function spans(beats: AnnotationBeat[], kind: IntervalKind): Span[] {
  if (kind === 'rr') return beats.slice(1).map((beat, i) => [peakMs(beats[i]), peakMs(beat)]);
  return beats.map(({ p, qrs, t }) => {
    if (kind === 'pr') return [p?.onset_ms, qrs?.onset_ms];
    if (kind === 'qrs') return [qrs?.onset_ms, qrs?.offset_ms];
    return [qrs?.onset_ms, t?.offset_ms];
  });
}

/**
 * The interval of the manual annotation whose length is the reference value, nearest to the given moment.
 * Null when the annotation has no such interval: then there is nothing to show.
 */
export function findInterval(
  annotations: AnnotationDoc,
  kind: IntervalKind,
  valueMs: number,
  at: { lead: string; timeMs: number },
): { startMs: number; endMs: number } | null {
  // Annotations of the whole record have no lead.
  const beats = annotations.beats.filter(({ lead }) => !lead || resolveRecordLead([lead], at.lead) !== null);
  const found = spans(beats, kind)
    .filter((span): span is [number, number] => span[0] != null && span[1] != null)
    .filter(([start, end]) => Math.abs(end - start - valueMs) <= ROUNDING_MS)
    .sort((a, b) => Math.abs(a[0] - at.timeMs) - Math.abs(b[0] - at.timeMs))[0];
  return found ? { startMs: found[0], endMs: found[1] } : null;
}
