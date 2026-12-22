import { useState } from 'react';
import { buildHash } from '../../app/routes';
import { CaseLoader } from '../../case/CaseLoader';
import { Badge } from '../../components/ui/Badge';
import { Button, LinkButton } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { EmptyState } from '../../components/ui/StateBlock';
import { modeLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import type { CaseIndexEntry } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import { SessionSummary } from './SessionSummary';
import { useSession, type RunnerMode } from './useSession';

const t = ru.session;

interface SessionRunnerProps {
  mode: RunnerMode;
  cases: CaseIndexEntry[];
  date: string;
  /** The caller mounts a new runner, so the session starts from a fresh choice of cases. */
  onRestart: () => void;
}

/** Several cases in a row with a common result. */
export function SessionRunner({ mode, cases, date, onRestart }: SessionRunnerProps) {
  const { progress } = useProgress();
  const session = useSession(mode, cases, date);
  const [confirming, setConfirming] = useState(false);
  const { queue, solved, position } = session;

  const title = modeLabel(mode);
  const back = { href: buildHash('practice'), label: t.back };

  if (queue.length === 0)
    return (
      <div className="stack-lg" data-testid={tid('{mode}-empty', { mode })}>
        <PageHeader title={title} lead={ru.practice.modes[mode]} back={back} />
        <EmptyState message={mode === 'review' ? t.emptyReview : t.empty}>
          <LinkButton href={buildHash('library')}>{t.toLibrary}</LinkButton>
        </EmptyState>
      </div>
    );

  if (session.finished)
    return (
      <SessionSummary
        mode={mode}
        queue={queue}
        solved={solved}
        endedEarly={session.endedEarly}
        back={back}
        onRestart={() => {
          session.forget();
          onRestart();
        }}
      />
    );

  const entry = queue[position];
  const isLast = position + 1 === queue.length;
  const end = () => {
    session.end();
    setConfirming(false);
    if (solved.length === 0) window.location.hash = back.href;
  };

  return (
    <div className="stack-lg" data-testid={tid('session-{mode}', { mode })}>
      <PageHeader title={title} lead={ru.practice.modes[mode]} back={back}>
        {mode === 'daily' && <span className="small muted">{t.date(date)}</span>}
        {mode === 'daily' && progress.daily[date]?.completed && <Badge tone="success">{t.doneToday}</Badge>}
        <Button variant="quiet" onClick={() => setConfirming(true)} data-testid={tid('session-end')}>
          {t.end}
        </Button>
      </PageHeader>
      <div className="stack-sm">
        <p>
          <strong>{t.caseOf(position + 1, queue.length)}</strong>
        </p>
        <ProgressBar value={(solved.length / queue.length) * 100} label={t.progressBar} />
      </div>
      <CaseLoader
        key={entry.case_id}
        caseId={entry.case_id}
        mode={mode}
        deferReview={mode === 'exam'}
        retryable={false}
        onCompleted={session.answer}
        testIdPrefix={`session-${mode}-${position}`}
        afterResult={
          <Button variant="primary" onClick={session.next} data-testid={tid('session-next')}>
            {isLast ? t.finish : t.next}
          </Button>
        }
      />
      <ConfirmDialog
        open={confirming}
        title={t.endTitle}
        confirmLabel={t.end}
        onConfirm={end}
        onCancel={() => setConfirming(false)}
      >
        <p>{t.endText}</p>
      </ConfirmDialog>
    </div>
  );
}
