import type { ReactNode } from 'react';
import { Tooltip } from '../components/ui/Tooltip';
import { ru } from '../copy/ru';
import type { ClinicalCase } from '../medical/schemas';
import { tid } from '../testing/testIds';
import styles from './Case.module.css';

const t = ru.caseView;

type Context = ClinicalCase['clinical_context'];

function Fact({ name, children, testId }: { name: string; children: ReactNode; testId?: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd data-testid={testId}>{children}</dd>
    </div>
  );
}

/** Translated source values; the original stands in the tooltip. */
function Items({ items }: { items: Context['medications'] }) {
  return items.map((item, i) => (
    <span key={item.original}>
      {i > 0 && '; '}
      <Tooltip text={t.translated(item.original)}>
        <span tabIndex={0}>{item.text}</span>
      </Tooltip>
    </span>
  ));
}

interface ClinicalContextPanelProps {
  context: Context;
  /** Comments of the source often name the diagnosis, so they are shown only after the answer. */
  answered: boolean;
}

/** What the metadata of the record say about the patient. Nothing is invented, missing fields are not shown. */
export function ClinicalContextPanel({ context, answered }: ClinicalContextPanelProps) {
  const { height_cm: height, weight_kg: weight, medications, recording_notes: notes } = context;
  return (
    <section className={styles.context} data-testid={tid('case-clinical-context')}>
      <dl className={styles.facts}>
        <Fact name={t.age} testId={tid('case-context-age')}>
          {context.age_display}
        </Fact>
        <Fact name={t.sex} testId={tid('case-context-sex')}>
          {context.sex_display}
        </Fact>
        {height != null && <Fact name={t.height}>{t.cm(height)}</Fact>}
        {weight != null && <Fact name={t.weight}>{t.kg(weight)}</Fact>}
        {medications.length > 0 && (
          <Fact name={t.medications} testId={tid('case-context-medications')}>
            <Items items={medications} />
          </Fact>
        )}
        {notes.length > 0 && (
          <Fact name={t.recordingNotes} testId={tid('case-context-recording-notes')}>
            <Items items={notes} />
          </Fact>
        )}
        {answered && context.source_comments.length > 0 && (
          <Fact name={t.sourceComments}>
            <Items items={context.source_comments} />
          </Fact>
        )}
      </dl>
      <p className="small muted">{context.note}</p>
    </section>
  );
}
