import { useState, type ReactNode } from 'react';
import { caseHash } from '../app/routes';
import { ru } from '../copy/ru';
import { EcgViewer } from '../ecg/viewer/EcgViewer';
import { useAsync } from '../hooks/useAsync';
import { loadCase, loadEcgRecord } from '../medical/loadData';
import { Button, LinkButton } from './ui/Button';
import { ErrorState, LoadingState } from './ui/StateBlock';
import styles from './EcgExample.module.css';

const t = ru.example;

function ExampleEcg({ caseId, annotated, testId }: { caseId: string; annotated: boolean; testId: string }) {
  const loaded = useAsync(async () => {
    const caseDoc = await loadCase(caseId);
    return { focus: caseDoc.focus, record: await loadEcgRecord(caseDoc.ecg_id) };
  }, [caseId]);
  if (loaded.loading) return <LoadingState label={ru.caseView.loadingRecord} />;
  if (!loaded.data) return <ErrorState message={ru.caseView.recordError} onRetry={loaded.reload} />;
  return <EcgViewer {...loaded.data} revealAnswers={annotated} testId={testId} />;
}

interface EcgExampleProps {
  caseId: string;
  title: string;
  /** What to look for on this ECG. */
  children?: ReactNode;
  /** Opens with the manual annotation, when the record has one. */
  annotated?: boolean;
  testId: string;
  toggleTestId: string;
  viewerTestId: string;
}

/** A real ECG inside a text. The signal is downloaded only after the student opens it. */
export function EcgExample(props: EcgExampleProps) {
  const { caseId, title, children, annotated = false, testId, toggleTestId, viewerTestId } = props;
  const [open, setOpen] = useState(false);
  return (
    <article className={styles.example} data-testid={testId}>
      <div className="stack-sm">
        <h3>{`${title} `}</h3>
        {children}
        <div className="row">
          <Button
            aria-expanded={open}
            aria-label={`${open ? t.hide : t.show}: ${title}`}
            onClick={() => setOpen((v) => !v)}
            data-testid={toggleTestId}
          >
            {open ? t.hide : t.show}
          </Button>
          <LinkButton variant="quiet" href={caseHash(caseId)} aria-label={`${t.openCase}: ${title}`}>
            {t.openCase}
          </LinkButton>
        </div>
      </div>
      {open && <ExampleEcg caseId={caseId} annotated={annotated} testId={viewerTestId} />}
    </article>
  );
}
