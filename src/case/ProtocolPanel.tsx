import { Button } from '../components/ui/Button';
import { Disclosure } from '../components/ui/Disclosure';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { ru } from '../copy/ru';
import { protocolSteps } from '../education/protocol';
import type { ClinicalCase, ProtocolOptions } from '../medical/schemas';
import { tid } from '../testing/testIds';
import { ProtocolStep } from './ProtocolStep';
import { TaskForm } from './TaskForm';
import type { CaseSession } from './useCaseSession';
import styles from './Case.module.css';

const t = ru.caseView;

function Hints({ session }: { session: CaseSession }) {
  const { hints, hintsUsed, takeHint } = session;
  if (hints.length === 0) return null;
  return (
    <div className="stack-sm">
      <div>
        <Button onClick={takeHint} disabled={hintsUsed >= hints.length} data-testid={tid('detective-hint')}>
          {t.hint(hintsUsed, hints.length)}
        </Button>
      </div>
      {hints.slice(0, hintsUsed).map((hint, index) => (
        <p key={hint} className={styles.hint} data-testid={tid('hint-{index}', { index })}>
          {hint}
        </p>
      ))}
      {hintsUsed > 0 && <p className="small muted">{t.hintCost}</p>}
    </div>
  );
}

interface ProtocolPanelProps {
  caseDoc: ClinicalCase;
  options: ProtocolOptions['lists'];
  session: CaseSession;
}

/** Reading protocol step by step, or only the tasks of the case in the quick mode. */
export function ProtocolPanel({ caseDoc, options, session }: ProtocolPanelProps) {
  const { answerMode, setAnswerMode } = session;
  return (
    <div className="stack">
      <SegmentedControl
        label={t.modeLabel}
        value={answerMode}
        options={[
          { value: 'stepwise', label: t.stepwise, testId: tid('protocol-mode-stepwise') },
          { value: 'quick', label: t.quick, testId: tid('protocol-mode-quick') },
        ]}
        onChange={setAnswerMode}
      />
      <Hints session={session} />
      {answerMode === 'quick' ? (
        <div className="stack">
          <TaskForm tasks={caseDoc.tasks} session={session} />
        </div>
      ) : (
        protocolSteps(caseDoc).map((step, index) => (
          <ProtocolStep key={step.stepId} index={index} step={step} options={options} session={session} />
        ))
      )}
      <Disclosure className="small" summary={t.scoring}>
        <p>{caseDoc.scoring_policy}</p>
      </Disclosure>
    </div>
  );
}
