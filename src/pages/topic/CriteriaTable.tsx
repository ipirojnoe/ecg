import { FootnoteRefs } from '../../components/Footnotes';
import { ScrollRegion } from '../../components/ui/ScrollRegion';
import { automatableLabel, criterionCondition, leadLabel, variantCondition } from '../../copy/labels';
import { ru } from '../../copy/ru';
import type { Criterion } from '../../medical/schemas';
import { tid } from '../../testing/testIds';

const t = ru.topic;

/** Thresholds that differ between the sources: all of them are shown, none is preferred. */
function Variants({ criterion }: { criterion: Criterion }) {
  const texts = (criterion.variants ?? []).map(variantCondition).filter(Boolean);
  if (texts.length === 0) return null;
  return (
    <div
      className="small muted"
      data-testid={tid('topic-criteria-variants-{criterionId}', { criterionId: criterion.criterion_id })}
    >
      {t.variants}
      <ul>
        {texts.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>
    </div>
  );
}

export function CriteriaTable({ criteria }: { criteria: Criterion[] }) {
  return (
    <ScrollRegion label={t.criteria}>
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{t.criterion}</th>
            <th scope="col">{t.condition}</th>
            <th scope="col">{t.leads}</th>
            <th scope="col">{t.how}</th>
            <th scope="col">{t.source}</th>
          </tr>
        </thead>
        <tbody>
          {criteria.map((criterion) => (
            <tr key={criterion.criterion_id}>
              <td>
                {criterion.name_ru}
                {criterion.notes && <div className="small muted">{criterion.notes}</div>}
              </td>
              <td>
                {criterionCondition(criterion)}
                <Variants criterion={criterion} />
              </td>
              <td>{criterion.leads.map(leadLabel).join(', ') || '—'}</td>
              <td>{automatableLabel(criterion.automatable)}</td>
              <td>
                <FootnoteRefs claimIds={criterion.claim_ids} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
