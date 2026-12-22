import { ru } from '../../copy/ru';
import { tid } from '../../testing/testIds';
import type { EcgLayout } from '../layout';
import type { MeasurementResult } from '../measurements';
import type { ViewerState } from './useViewerState';

const t = ru.ecg;

/** Phrase for the live region: where the keyboard cursor is, or what has been measured. */
function announcement(state: ViewerState, layout: EcgLayout): string {
  const { announce, caliper, cursor } = state;
  const label = (cellId?: string) => layout.cells.find((c) => c.id === cellId)?.displayLabel ?? '';
  if (announce === 'cursor' && cursor) return t.cursorAt(label(cursor.cellId), cursor.timeMs);
  if (announce !== 'caliper' || !caliper) return '';
  const [first] = caliper.points;
  return caliper.result?.text ?? t.pointAt(label(first.cellId), first.timeMs);
}

interface ViewerSpeechProps {
  descriptionId: string;
  state: ViewerState;
  layout: EcgLayout;
  leadLabels: string[];
  measurement: MeasurementResult | null;
}

/** What a screen reader says about the canvas. */
export function ViewerSpeech({ descriptionId, state, layout, leadLabels, measurement }: ViewerSpeechProps) {
  const { leadsDisplayed, cells } = layout;
  return (
    <>
      <p id={descriptionId} className="visually-hidden">
        {t.description({
          leads: leadsDisplayed.length === 1 ? cells[0].displayLabel : leadLabels.join(', '),
          speed: state.speed,
          gain: state.gain,
          tool: t.toolNames[state.tool],
          measurement: measurement?.text ?? null,
        })}
      </p>
      <p className="visually-hidden" role="status" data-testid={tid('ecg-announcer')}>
        {announcement(state, layout)}
      </p>
    </>
  );
}
