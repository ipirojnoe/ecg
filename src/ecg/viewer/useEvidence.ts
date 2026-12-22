import { useEffect, useMemo, useRef, type Dispatch } from 'react';
import type { EcgEvidence } from '../evidence';
import { channelOptionValue, type EcgLayout } from '../layout';
import { evidenceRects, type HighlightRect } from '../renderer/highlights';
import type { ViewerAction } from './useViewerState';

const NONE: HighlightRect[] = [];

interface EvidenceOptions {
  evidence: EcgEvidence | null;
  layout: EcgLayout;
  cssScale: number;
  recordLeads: string[];
  wrapper: HTMLElement | null;
  scroller: HTMLElement | null;
  dispatch: Dispatch<ViewerAction>;
}

/**
 * Rectangles over the interval to show. A new interval is brought on the screen once; after that the user is free
 * to move away from it.
 */
export function useEvidence(options: EvidenceOptions): HighlightRect[] {
  const { evidence, layout, cssScale, recordLeads, wrapper, scroller, dispatch } = options;
  const rects = useMemo(() => (evidence ? evidenceRects(layout, evidence) : NONE), [evidence, layout]);
  const requested = useRef<EcgEvidence | null>(null);
  const scrolled = useRef<EcgEvidence | null>(null);

  useEffect(() => {
    if (!evidence || !wrapper) return;
    if (requested.current !== evidence) {
      requested.current = evidence;
      wrapper.scrollIntoView?.({ block: 'nearest' });
      if (rects.length === 0) {
        const { lead, startMs, endMs } = evidence;
        const index = recordLeads.findIndex((name) => name.toLowerCase() === lead.toLowerCase());
        const channel = channelOptionValue(recordLeads, Math.max(0, index));
        dispatch({ type: 'showInterval', lead: channel, startMs, endMs });
        return;
      }
    }
    if (scrolled.current === evidence || rects.length === 0 || !scroller) return;
    scrolled.current = evidence;
    const { x, width } = rects[rects.length - 1];
    scroller.scrollLeft = (x + width / 2) * cssScale - scroller.clientWidth / 2;
  }, [evidence, rects, recordLeads, cssScale, wrapper, scroller, dispatch]);

  return rects;
}
