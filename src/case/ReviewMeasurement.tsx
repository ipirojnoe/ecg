import { Button } from '../components/ui/Button';
import { ru } from '../copy/ru';
import type { EcgEvidence } from '../ecg/evidence';
import { parseNumericInput } from '../education/grading';
import { tid } from '../testing/testIds';
import styles from './Case.module.css';

const t = ru.review;

export interface ShowOnEcg {
  evidence: Map<string, EcgEvidence>;
  onShow: (evidence: EcgEvidence) => void;
}

interface ReviewMeasurementProps {
  /** Task or protocol field the evidence belongs to. */
  evidenceKey: string;
  input: string | number | null | undefined;
  reference: { value: number; unit: string; tolerance: number };
  show: ShowOnEcg;
  testId?: string;
}

/** Given number next to the reference, with the place on the ECG where the reference was measured. */
export function ReviewMeasurement({ evidenceKey, input, reference, show, testId }: ReviewMeasurementProps) {
  const parsed = parseNumericInput(input);
  const value = Number.isNaN(parsed) ? null : parsed;
  const { unit, tolerance } = reference;
  const evidence = show.evidence.get(evidenceKey);
  const index = [...show.evidence.keys()].indexOf(evidenceKey);
  return (
    <div className="stack-sm" data-testid={testId}>
      <div className={styles.answers}>
        <div>
          <strong className="small muted">{t.yours}</strong>
          <p>{t.value(value, unit)}</p>
        </div>
        <div>
          <strong className="small muted">{t.reference}</strong>
          <p>{t.value(reference.value, unit)}</p>
        </div>
      </div>
      <p className="small muted">
        {t.tolerance(tolerance, unit)}
        {value !== null && `. ${t.difference(value - reference.value, unit)}`}{' '}
      </p>
      {evidence && (
        <div>
          <Button
            aria-label={t.showLabel(evidence.label)}
            onClick={() => show.onShow({ ...evidence })}
            data-testid={tid('review-show-on-ecg-{index}', { index })}
          >
            {t.showOnEcg}
          </Button>
        </div>
      )}
    </div>
  );
}
