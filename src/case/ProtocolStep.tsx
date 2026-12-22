import { Select } from '../components/ui/Select';
import { TextArea } from '../components/ui/TextArea';
import { ru } from '../copy/ru';
import {
  fieldInterval,
  PROTOCOL_FIELD_POINTS,
  type ProtocolField,
  type StepContent,
} from '../education/protocol';
import type { ProtocolOptions } from '../medical/schemas';
import { tid } from '../testing/testIds';
import { MeasuredField } from './MeasuredField';
import { TaskForm } from './TaskForm';
import type { CaseSession } from './useCaseSession';
import styles from './Case.module.css';

const t = ru.protocol;

interface FieldProps {
  field: ProtocolField;
  options: ProtocolOptions['lists'];
  session: CaseSession;
}

function Field({ field, options, session }: FieldProps) {
  const { field_id: id, input } = field;
  const answer = session.protocol[id];
  if (input === 'text')
    return (
      <TextArea
        label={t.freeText}
        value={answer?.text ?? ''}
        onValueChange={(text) => session.answerField(id, { text })}
        data-testid={tid('case-final-conclusion')}
      />
    );
  if (input === 'select')
    return (
      <div data-answer-group>
        <Select
          label={t.field(id)}
          value={answer?.selected ?? ''}
          onChange={(e) => session.answerField(id, { selected: e.target.value || null })}
          data-testid={tid('protocol-field-{fieldId}', { fieldId: id })}
        >
          <option value="">{t.notSelected}</option>
          {options[field.options_ref ?? '']?.options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </Select>
      </div>
    );
  return (
    <MeasuredField
      label={t.field(id)}
      unit={id === 'hr_bpm' ? 'bpm' : 'ms'}
      interval={fieldInterval(id)}
      measurement={session.measurement}
      value={answer?.numeric}
      onValueChange={(numeric) => session.answerField(id, { numeric })}
      testId={tid('protocol-field-{fieldId}', { fieldId: id })}
    />
  );
}

interface ProtocolStepProps {
  index: number;
  step: StepContent;
  options: ProtocolOptions['lists'];
  session: CaseSession;
}

/** One step: what gives points comes first, then the fields for self-check. */
export function ProtocolStep({ index, step, options, session }: ProtocolStepProps) {
  const { stepId, tasks, graded, selfCheck } = step;
  const free = selfCheck.filter((field) => field.input === 'text');
  const checked = selfCheck.filter((field) => field.input !== 'text');
  const fields = (list: ProtocolField[]) => (
    <div className={styles.fields}>
      {list.map((field) => (
        <Field key={field.field_id} field={field} options={options} session={session} />
      ))}
    </div>
  );
  return (
    <section className={styles.step} data-testid={tid('protocol-step-{stepId}', { stepId })}>
      <h3 className={styles.stepTitle}>
        <span aria-hidden="true">{index + 1}</span>
        {t.steps[stepId]}
      </h3>
      <TaskForm tasks={tasks} session={session} />
      {graded.length > 0 && (
        <div className="stack-sm">
          <p className="small muted">{`${t.graded(PROTOCOL_FIELD_POINTS)} `}</p>
          {fields(graded)}
        </div>
      )}
      {checked.length > 0 && (
        <div className="stack-sm">
          <p className="small muted" data-testid={tid('protocol-self-check-{stepId}', { stepId })}>
            {`${t.selfCheck} `}
          </p>
          {fields(checked)}
        </div>
      )}
      {free.length > 0 && fields(free)}
    </section>
  );
}
