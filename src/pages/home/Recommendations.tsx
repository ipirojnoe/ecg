import { buildHash } from '../../app/routes';
import { CaseRows } from '../../case/CaseRows';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Meter } from '../../components/ui/Meter';
import { ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { sectionLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { recommendCases, recommendedSections, type ProgressState } from '../../education/progress';
import { useAsync } from '../../hooks/useAsync';
import { loadCaseIndex } from '../../medical/loadData';
import { tid } from '../../testing/testIds';

const t = ru.home;

/** Records of the right level, while there are too few answers to speak about sections. */
function FirstCases({ progress }: { progress: ProgressState }) {
  const index = useAsync(loadCaseIndex, []);
  if (index.loading) return <LoadingState />;
  if (!index.data) return <ErrorState onRetry={index.reload} />;
  return (
    <div className="stack">
      <p className="small muted">{t.firstCases}</p>
      <CaseRows cases={recommendCases(progress, index.data.cases, 3)} testId="recommended-case-{caseId}" />
    </div>
  );
}

/** Up to three sections with the lowest mastery, with the practice on each of them. */
export function Recommendations({ progress }: { progress: ProgressState }) {
  const sections = recommendedSections(progress);
  return (
    <Card
      title={t.recommendations}
      aside={<a href={buildHash('progress')}>{t.toProgress}</a>}
      data-testid={tid('home-recommendations')}
    >
      {sections.length === 0 ? (
        <FirstCases progress={progress} />
      ) : (
        <ul className="rows">
          {sections.map(({ key, percentage }) => (
            <li key={key}>
              <div>
                <Meter label={sectionLabel(key)} value={percentage} />
              </div>
              <LinkButton
                href={buildHash('library', {}, { section: key })}
                aria-label={`${ru.common.practiceTopic}: ${sectionLabel(key)}`}
              >
                {ru.common.practiceTopic}
              </LinkButton>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
