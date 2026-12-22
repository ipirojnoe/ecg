import { Icon } from '../components/ui/Icon';
import { ru } from '../copy/ru';
import { parseNumericInput, type CaseGradeResult } from '../education/grading';
import {
  PROTOCOL_FIELD_POINTS,
  protocolSteps,
  type ProtocolField,
  type ProtocolResponses,
} from '../education/protocol';
import type { ClinicalCase, ProtocolOptions } from '../medical/schemas';
import { ReviewMeasurement, type ShowOnEcg } from './ReviewMeasurement';
import styles from './Case.module.css';

const t = ru.review;

interface ReviewProtocolProps {
  caseDoc: ClinicalCase;
  grades: NonNullable<CaseGradeResult['protocol']>;
  answers: ProtocolResponses;
  options: ProtocolOptions['lists'];
  show: ShowOnEcg;
}

/** Protocol by steps: graded fields next to the reference, then everything that has no reference. */
export function ReviewProtocol({ caseDoc, grades, answers, options, show }: ReviewProtocolProps) {
  const steps = protocolSteps(caseDoc);
  const labelOf = (field: ProtocolField, id: string | null | undefined) =>
    options[field.options_ref ?? '']?.options.find((option) => option.id === id)?.label;
  const given = (field: ProtocolField) => {
    const answer = answers[field.field_id];
    if (field.input === 'select') return t.answers([labelOf(field, answer?.selected) ?? []].flat());
    const value = parseNumericInput(answer?.numeric);
    return t.value(Number.isNaN(value) ? null : value, field.field_id === 'hr_bpm' ? 'bpm' : 'ms');
  };
  const findings = caseDoc.normalized_diagnoses.map((topic) => topic.name_ru);
  const conclusion = answers.free_text?.text?.trim();
  const selfCheck = steps.flatMap((step) => step.selfCheck).filter((field) => field.input !== 'text');

  const graded = (field: ProtocolField) => {
    const { field_id: id, reference, input } = field;
    const score = (grades.fields.find((f) => f.fieldId === id)?.score ?? 0) * PROTOCOL_FIELD_POINTS;
    return (
      <div key={id} className="stack-sm">
        <div className="row-between">
          <strong className={styles.mark} data-correct={score > 0}>
            <Icon name={score > 0 ? 'check' : 'close'} size={14} />
            {ru.protocol.field(id)}
          </strong>
          <span className="small muted">{t.taskScore(score, PROTOCOL_FIELD_POINTS)}</span>
        </div>
        {input === 'number' && reference?.value != null && reference.unit ? (
          <ReviewMeasurement
            evidenceKey={id}
            input={answers[id]?.numeric}
            reference={{ value: reference.value, unit: reference.unit, tolerance: reference.tolerance ?? 0 }}
            show={show}
          />
        ) : (
          <div className={styles.answers}>
            <div>
              <strong className="small muted">{t.yours}</strong>
              <p>{given(field)}</p>
            </div>
            <div>
              <strong className="small muted">{t.reference}</strong>
              <p>{t.answers((reference?.correct_ids ?? []).flatMap((x) => labelOf(field, x) ?? []))}</p>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className={styles.taskResult}>
      <h3>{t.protocolTitle}</h3>
      {steps
        .filter((step) => step.graded.length > 0)
        .map((step) => (
          <div key={step.stepId} className="stack-sm">
            <h4>{`${ru.protocol.steps[step.stepId]} `}</h4>
            {step.graded.map(graded)}
          </div>
        ))}
      {selfCheck.length > 0 && (
        <div className="stack-sm">
          <h4>{t.selfCheckTitle}</h4>
          <p className="small muted">{t.selfCheckNote}</p>
          <dl className={styles.selfCheck}>
            {selfCheck.map((field) => (
              <div key={field.field_id}>
                <dt>{ru.protocol.field(field.field_id)}</dt>
                <dd>{`${given(field)} `}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {conclusion && (
        <div className={styles.answers}>
          <div>
            <strong className="small muted">{t.yourConclusion}</strong>
            <p>{conclusion}</p>
          </div>
          <div>
            <strong className="small muted">{t.referenceFindings}</strong>
            <p>{findings.length > 0 ? findings.join('; ') : t.noTopics}</p>
          </div>
        </div>
      )}
    </section>
  );
}
