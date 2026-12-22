import { buildHash, type SessionMode } from '../../app/routes';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { modeLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { dueReviewItems, todayIso } from '../../education/progress';
import { useAsync } from '../../hooks/useAsync';
import { loadCaseIndex } from '../../medical/loadData';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';

const t = ru.practice;

type Mode = SessionMode | 'free';

const TRAINING: Mode[] = ['free', 'daily', 'review', 'campaign'];
const ASSESSMENT: Mode[] = ['shift', 'detective', 'exam'];

const hrefOf = (mode: Mode) => (mode === 'free' ? buildHash('library') : buildHash('session', { mode }));

function ModeList({ modes, notes }: { modes: Mode[]; notes: Record<Mode, string> }) {
  const { sessions } = useProgress().progress;
  return (
    <ul className="rows">
      {modes.map((mode) => {
        // The newest session stands first.
        const last = sessions.find((s) => s.mode === mode);
        return (
          <li key={mode} data-testid={tid('practice-mode-{mode}', { mode })}>
            <div className="stack-sm">
              <div className="row">
                <h3>{`${modeLabel(mode)} `}</h3>
                <span className="small muted">{notes[mode]}</span>
              </div>
              <p className="muted">{`${t.modes[mode]} `}</p>
              <p className="small muted">
                {[t.graded[mode], last && t.last(last.percentage, last.date)].filter(Boolean).join(' ')}
              </p>
            </div>
            <LinkButton
              href={hrefOf(mode)}
              aria-label={`${t.open}: ${modeLabel(mode)}`}
              data-testid={tid('start-mode-{mode}', { mode })}
            >
              {t.open}
            </LinkButton>
          </li>
        );
      })}
    </ul>
  );
}

export default function PracticePage() {
  const { progress } = useProgress();
  const index = useAsync(loadCaseIndex, []);
  const date = todayIso();
  const notes: Record<Mode, string> = {
    free: index.data ? t.inLibrary(index.data.cases.length) : '',
    daily: progress.daily[date]?.completed ? t.dailyDone : t.threeCases,
    review: t.due(dueReviewItems(progress, date).length),
    campaign: t.modulesDone(progress.completedModules.length),
    detective: t.oneCase,
    shift: t.threeCases,
    exam: t.threeCases,
  };
  return (
    <>
      <PageHeader title={t.title} tabTitle={ru.shell.routes.practice} lead={t.lead}>
        <LinkButton href={buildHash('compare')}>{t.compare}</LinkButton>
      </PageHeader>
      <Card title={t.training}>
        <ModeList modes={TRAINING} notes={notes} />
      </Card>
      <Card title={t.assessment}>
        <ModeList modes={ASSESSMENT} notes={notes} />
      </Card>
    </>
  );
}
