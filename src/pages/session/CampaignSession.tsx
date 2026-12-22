import { buildHash } from '../../app/routes';
import { ModuleRow } from '../../components/ModuleRow';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { modeLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { useAsync } from '../../hooks/useAsync';
import { loadCurriculum } from '../../medical/loadData';
import type { LessonModule } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';

const t = ru.session;

function Campaign({ modules }: { modules: LessonModule[] }) {
  const { completedModules } = useProgress().progress;
  const next = modules.find((m) => !completedModules.includes(m.module_id));
  const done = modules.filter((m) => completedModules.includes(m.module_id)).length;
  return (
    <>
      <div className="stack" data-testid={tid('campaign-mode')}>
        <p>{t.campaignModules(done, modules.length)}</p>
        <ProgressBar
          value={(done / modules.length) * 100}
          label={ru.learn.progressBar}
          testId={tid('campaign-progress')}
        />
        {!next && <p>{t.campaignDone}</p>}
        <div className="row">
          {next && (
            <LinkButton
              variant="primary"
              href={buildHash('lesson', { moduleId: next.module_id })}
              data-testid={tid('campaign-next')}
            >
              {done === 0 ? t.campaignStart(next.title) : t.campaignResume(next.title)}
            </LinkButton>
          )}
          <LinkButton href={buildHash('session', { mode: 'exam' })}>{t.exam}</LinkButton>
          <LinkButton variant="quiet" href={buildHash('learn')}>
            {t.program}
          </LinkButton>
        </div>
      </div>
      <Card>
        <ul className="rows">
          {modules.map((m) => (
            <ModuleRow key={m.module_id} module={m} />
          ))}
        </ul>
      </Card>
    </>
  );
}

/** Modules of the program one after another. */
export function CampaignSession() {
  const curriculum = useAsync(loadCurriculum, []);
  return (
    <>
      <PageHeader
        title={modeLabel('campaign')}
        lead={t.campaignLead}
        back={{ href: buildHash('practice'), label: t.back }}
      />
      {curriculum.loading && <LoadingState lines={8} />}
      {curriculum.error && <ErrorState message={ru.learn.loadError} onRetry={curriculum.reload} />}
      {curriculum.data && <Campaign modules={curriculum.data.modules} />}
    </>
  );
}
