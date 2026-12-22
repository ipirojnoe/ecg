import { buildHash } from '../../app/routes';
import { ModuleRow } from '../../components/ModuleRow';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { ru } from '../../copy/ru';
import { useAsync } from '../../hooks/useAsync';
import { loadCurriculum } from '../../medical/loadData';
import type { Curriculum } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';

const t = ru.learn;

function Program({ curriculum }: { curriculum: Curriculum }) {
  const { completedModules } = useProgress().progress;
  const isDone = (moduleId: string) => completedModules.includes(moduleId);
  const { modules } = curriculum;
  const done = modules.filter((m) => isDone(m.module_id)).length;
  return (
    <>
      <div className="stack-sm">
        <p>{t.done(done, modules.length)}</p>
        <ProgressBar
          value={(done / modules.length) * 100}
          label={t.progressBar}
          testId={tid('campaign-progress')}
        />
      </div>
      {curriculum.levels.map(({ level, title, description }) => {
        const ofLevel = modules.filter((m) => m.level === level).sort((a, b) => a.order - b.order);
        return (
          <Card
            key={level}
            title={t.level(level, title)}
            aside={t.levelDone(ofLevel.filter((m) => isDone(m.module_id)).length, ofLevel.length)}
            data-testid={tid('learn-level-{level}', { level })}
          >
            <p className="muted">{`${description} `}</p>
            <ul className="rows">
              {ofLevel.map((m) => (
                <ModuleRow key={m.module_id} module={m} />
              ))}
            </ul>
          </Card>
        );
      })}
    </>
  );
}

export default function LearnPage() {
  const curriculum = useAsync(loadCurriculum, []);
  const { completedModules } = useProgress().progress;
  const next = curriculum.data?.modules.find((m) => !completedModules.includes(m.module_id));
  return (
    <>
      <PageHeader title={t.title} tabTitle={ru.shell.routes.learn} lead={t.lead}>
        {next && (
          <LinkButton variant="primary" href={buildHash('lesson', { moduleId: next.module_id })}>
            {completedModules.length > 0 ? t.resume : t.start}
          </LinkButton>
        )}
        <LinkButton href={buildHash('session', { mode: 'campaign' })}>{t.campaign}</LinkButton>
      </PageHeader>
      {curriculum.loading && <LoadingState lines={8} />}
      {curriculum.error && <ErrorState message={t.loadError} onRetry={curriculum.reload} />}
      {curriculum.data && <Program curriculum={curriculum.data} />}
    </>
  );
}
