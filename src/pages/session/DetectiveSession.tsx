import { useState } from 'react';
import { buildHash } from '../../app/routes';
import { CaseLoader } from '../../case/CaseLoader';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState } from '../../components/ui/StateBlock';
import { modeLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { selectCasesForMode } from '../../education/progress';
import type { CaseIndexEntry } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import { singleCaseSession } from '../../education/sessionResult';

const t = ru.session;

/** One case at a time, with hints. */
export function DetectiveSession({ cases, date }: { cases: CaseIndexEntry[]; date: string }) {
  const { progress, actions } = useProgress();
  // Fixed for the visit: a recorded result must not reorder the queue and replace the open case.
  const [queue] = useState(() => selectCasesForMode('detective', cases, progress, date, 5));
  const [index, setIndex] = useState(0);
  const current = queue[index % Math.max(1, queue.length)];
  return (
    <div className="stack-lg" data-testid={tid('detective-mode')}>
      <PageHeader
        title={modeLabel('detective')}
        lead={t.detectiveLead}
        back={{ href: buildHash('practice'), label: t.back }}
      >
        <Button onClick={() => setIndex((i) => i + 1)} data-testid={tid('detective-another')}>
          {t.another}
        </Button>
      </PageHeader>
      {current ? (
        <CaseLoader
          key={`${index}:${current.case_id}`}
          caseId={current.case_id}
          mode="detective"
          hintsEnabled
          testIdPrefix="detective"
          onCompleted={(result) =>
            actions.recordSession(
              singleCaseSession('detective', current.case_id, date, progress.sessions, result),
            )
          }
        />
      ) : (
        <EmptyState message={t.empty} />
      )}
    </div>
  );
}
