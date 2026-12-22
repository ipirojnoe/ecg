import { buildHash, caseHash, type PageProps } from '../../app/routes';
import { CaseLoader } from '../../case/CaseLoader';
import { LinkButton } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState, NotFoundState } from '../../components/ui/StateBlock';
import { ru } from '../../copy/ru';
import { singleCaseSession } from '../../education/sessionResult';
import { todayIso, type SessionResult } from '../../education/progress';
import { useAsync } from '../../hooks/useAsync';
import { loadCaseIndex } from '../../medical/loadData';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';

const t = ru.caseView;

const MODES: readonly SessionResult['mode'][] = ['campaign', 'detective', 'free', 'review', 'single'];

/** One case by its address. The mode in the address goes to the history. */
export default function CasePage({ params, query }: PageProps) {
  const { caseId } = params;
  const { progress, actions } = useProgress();
  const index = useAsync(loadCaseIndex, []);
  const back = { href: buildHash('practice'), label: t.back };
  const mode = MODES.find((m) => m === (query.get('mode') ?? 'free')) ?? 'single';

  if (index.loading) return <LoadingState label={t.loadingCase} lines={8} />;
  if (!index.data) return <ErrorState message={t.loadError} onRetry={index.reload} />;
  const { cases } = index.data;
  const entry = cases.find((c) => c.case_id === caseId);
  if (!entry)
    return (
      <>
        <PageHeader title={ru.notFound.title} back={back} />
        <NotFoundState
          message={ru.notFound.case}
          href={buildHash('library')}
          action={ru.notFound.toLibrary}
        />
      </>
    );
  const byNumber = [...cases].sort((a, b) => a.display_number - b.display_number);
  const next = byNumber[(byNumber.indexOf(entry) + 1) % byNumber.length];
  return (
    <CaseLoader
      key={`${caseId}:${mode}`}
      caseId={caseId}
      mode={mode}
      hintsEnabled={mode === 'detective'}
      back={back}
      onCompleted={(result) =>
        actions.recordSession(singleCaseSession(mode, caseId, todayIso(), progress.sessions, result))
      }
      afterResult={
        <>
          <LinkButton variant="primary" href={caseHash(next.case_id, mode)} data-testid={tid('case-next')}>
            {t.next}
          </LinkButton>
          <LinkButton href={buildHash('compare', {}, { a: caseId })}>{t.toCompare}</LinkButton>
        </>
      }
    />
  );
}
