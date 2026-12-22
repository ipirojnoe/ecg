import { buildHash } from '../../app/routes';
import { CaseRows } from '../../case/CaseRows';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { formatPercent } from '../../copy/format';
import { difficultyLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import {
  adaptiveDifficulty,
  averageMastery,
  dueReviewItems,
  levelFromXp,
  recommendCases,
  todayIso,
} from '../../education/progress';
import { useAsync } from '../../hooks/useAsync';
import { loadCaseIndex } from '../../medical/loadData';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import { Accuracy } from './Accuracy';
import { DailyCalendar } from './DailyCalendar';
import { Mastery } from './Mastery';
import styles from './ProgressPage.module.css';

const t = ru.progress;

export default function ProgressPage() {
  const { progress } = useProgress();
  const index = useAsync(loadCaseIndex, []);
  const due = dueReviewItems(progress, todayIso()).length;
  const facts = [
    { label: t.average, value: formatPercent(averageMastery(progress)), note: t.averageNote },
    {
      label: t.solved,
      value: String(Object.keys(progress.cases).length),
      note: t.solvedNote(progress.datasetsPracticed.length),
    },
    { label: t.due, value: String(due), note: t.dueNote, testId: tid('progress-review-due') },
    { label: t.target, value: difficultyLabel(adaptiveDifficulty(progress)), note: t.targetNote },
  ];
  return (
    <>
      <PageHeader title={t.title} lead={t.lead} />
      <Card>
        <dl className={styles.facts}>
          {facts.map((fact) => (
            <div key={fact.label} data-testid={fact.testId}>
              <dt className="small muted">{fact.label}</dt>
              <dd className={styles.value}>{fact.value}</dd>
              <dd className="small muted">{fact.note}</dd>
            </div>
          ))}
        </dl>
        {due > 0 && (
          <div className={styles.foot}>
            <LinkButton variant="primary" href={buildHash('session', { mode: 'review' })}>
              {t.toReview}
            </LinkButton>
          </div>
        )}
      </Card>
      <Mastery progress={progress} />
      <DailyCalendar progress={progress} />
      <Accuracy progress={progress} />
      <Card title={t.recommendations}>
        {index.loading && <LoadingState />}
        {index.error && <ErrorState onRetry={index.reload} />}
        {index.data && (
          <CaseRows
            cases={recommendCases(progress, index.data.cases, 5)}
            testId="recommended-case-{caseId}"
          />
        )}
      </Card>
      <div className="row-between">
        <span className="small muted">
          {t.level(levelFromXp(progress.xp).level)}. {t.xp(progress.xp)}
        </span>
        <div className="row">
          <LinkButton href={buildHash('history')}>{t.history}</LinkButton>
          <LinkButton href={buildHash('achievements')}>{t.achievements}</LinkButton>
        </div>
      </div>
    </>
  );
}
