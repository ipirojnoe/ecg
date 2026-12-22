import { buildHash } from '../../app/routes';
import { EcgExample } from '../../components/EcgExample';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { ru } from '../../copy/ru';
import { useAsync } from '../../hooks/useAsync';
import { loadCaseIndex } from '../../medical/loadData';
import type { KnowledgeCard } from '../../medical/schemas';
import { tid } from '../../testing/testIds';

const t = ru.topic;

/** More examples stand in the library. */
const SHOWN = 3;

/** Real records of the topic: those with manual annotations go first, then the easier ones. */
export function TopicExamples({ card }: { card: KnowledgeCard }) {
  const index = useAsync(loadCaseIndex, []);
  const cases = (index.data?.cases ?? [])
    .filter((c) => card.related_cases.includes(c.case_id))
    .sort(
      (a, b) =>
        Number(b.has_annotations) - Number(a.has_annotations) ||
        a.difficulty - b.difficulty ||
        a.display_number - b.display_number,
    );
  const empty = card.related_cases.length === 0;
  return (
    <Card title={t.cases} data-testid={tid('topic-related-cases')}>
      <p className="small muted prose">{empty ? t.noCases : t.casesHint}</p>
      {!empty && index.loading && <LoadingState />}
      {!empty && index.error && <ErrorState onRetry={index.reload} />}
      {cases.length > 0 && (
        <div className="rows">
          {cases.slice(0, SHOWN).map(({ case_id: caseId, title, has_annotations: annotated, ...facts }) => (
            <EcgExample
              key={caseId}
              caseId={caseId}
              title={title}
              annotated={annotated}
              testId={tid('topic-example-{caseId}', { caseId })}
              toggleTestId={tid('topic-example-toggle-{caseId}', { caseId })}
              viewerTestId={tid('topic-canvas-{caseId}', { caseId })}
            >
              <p className="small muted">{ru.recordFacts(facts)}</p>
            </EcgExample>
          ))}
        </div>
      )}
      {cases.length > SHOWN && (
        <div>
          <LinkButton href={buildHash('library', {}, { topic: card.taxonomy_id })}>
            {t.allCases(cases.length)}
          </LinkButton>
        </div>
      )}
    </Card>
  );
}
