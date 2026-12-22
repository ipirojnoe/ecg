import { useState } from 'react';
import type { PageProps } from '../../app/routes';
import { ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { ru } from '../../copy/ru';
import { todayIso } from '../../education/progress';
import { useAsync } from '../../hooks/useAsync';
import { loadCaseIndex } from '../../medical/loadData';
import { CampaignSession } from './CampaignSession';
import { DetectiveSession } from './DetectiveSession';
import { SessionRunner } from './SessionRunner';
import type { RunnerMode } from './useSession';

function CaseSession({ mode }: { mode: 'detective' | RunnerMode }) {
  const index = useAsync(loadCaseIndex, []);
  const [date] = useState(() => todayIso());
  const [attempt, setAttempt] = useState(0);
  if (index.loading) return <LoadingState lines={8} />;
  if (!index.data) return <ErrorState message={ru.library.loadError} onRetry={index.reload} />;
  const { cases } = index.data;
  if (mode === 'detective') return <DetectiveSession cases={cases} date={date} />;
  return (
    <SessionRunner
      key={attempt}
      mode={mode}
      cases={cases}
      date={date}
      onRestart={() => setAttempt((n) => n + 1)}
    />
  );
}

export default function SessionPage({ params }: PageProps) {
  const { mode } = params;
  if (mode === 'campaign') return <CampaignSession />;
  return <CaseSession key={mode} mode={mode as 'detective' | RunnerMode} />;
}
