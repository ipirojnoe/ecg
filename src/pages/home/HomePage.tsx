import { buildHash } from '../../app/routes';
import { uniqueEcgCount } from '../../components/recordCount';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { ru } from '../../copy/ru';
import { casesSolvedOn, dueReviewItems, todayIso, type ProgressState } from '../../education/progress';
import { useAsync } from '../../hooks/useAsync';
import { loadCaseIndex, loadCurriculum } from '../../medical/loadData';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import { ContinueCard } from './ContinueCard';
import { Recommendations } from './Recommendations';

const t = ru.home;

interface CardProps {
  progress: ProgressState;
  today: string;
}

function DailyCard({ progress, today }: CardProps) {
  const { dailyGoal } = progress.settings;
  const solved = casesSolvedOn(progress, today);
  const done = Boolean(progress.daily[today]?.completed);
  return (
    <Card title={t.goal} aside={t.streak(progress.streak.current)} data-testid={tid('home-daily')}>
      <div className="stack">
        <p>{t.goalText(solved, dailyGoal)}</p>
        <ProgressBar value={(solved / dailyGoal) * 100} label={t.goalBar} />
        <p className="small muted">{done ? t.dailyDone : t.dailySet}</p>
        <div>
          <LinkButton href={buildHash('session', { mode: 'daily' })} data-testid={tid('start-daily')}>
            {done ? t.dailyOpen : t.dailyStart}
          </LinkButton>
        </div>
      </div>
    </Card>
  );
}

function ReviewCard({ progress, today }: CardProps) {
  const due = dueReviewItems(progress, today).length;
  return (
    <Card title={t.review} data-testid={tid('home-review-due')}>
      <div className="stack">
        <p>{due > 0 ? t.reviewDue(due) : t.reviewNone}</p>
        {due > 0 && (
          <div>
            <LinkButton href={buildHash('session', { mode: 'review' })} data-testid={tid('open-review')}>
              {t.reviewStart}
            </LinkButton>
          </div>
        )}
      </div>
    </Card>
  );
}

/** What to do now, on one screen. Points and statistics live on the progress page. */
export default function HomePage() {
  const { progress } = useProgress();
  const index = useAsync(loadCaseIndex, []);
  const curriculum = useAsync(loadCurriculum, []);
  const today = todayIso();
  return (
    <>
      <PageHeader
        title={t.title}
        tabTitle={ru.shell.routes.home}
        lead={t.lead(index.data ? uniqueEcgCount(index.data.cases) : null)}
      />
      <div className="grid-2">
        <ContinueCard progress={progress} modules={curriculum.data?.modules ?? []} today={today} />
        <DailyCard progress={progress} today={today} />
        <ReviewCard progress={progress} today={today} />
        <Recommendations progress={progress} />
      </div>
      {progress.xp === 0 && (
        <Card title={t.about}>
          <div className="stack">
            <ul className="prose">
              {t.aboutFacts.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
            <a href={buildHash('about')}>{t.aboutMore}</a>
          </div>
        </Card>
      )}
    </>
  );
}
