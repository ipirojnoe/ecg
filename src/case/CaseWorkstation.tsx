import { useState, type ReactNode } from 'react';
import type { SheetPosition } from '../components/ui/BottomSheet';
import { Button } from '../components/ui/Button';
import { ru } from '../copy/ru';
import type { EcgEvidence } from '../ecg/evidence';
import { EcgViewer } from '../ecg/viewer/EcgViewer';
import type { CaseGradeResult } from '../education/grading';
import type { CaseAnswers } from '../education/progress';
import { protocolSteps, type ProtocolResponses } from '../education/protocol';
import { useScreenSize } from '../hooks/useMediaQuery';
import type { ClinicalCase, EcgRecord, ProtocolOptions } from '../medical/schemas';
import { tid } from '../testing/testIds';
import { CaseHeader } from './CaseHeader';
import { CasePanel } from './CasePanel';
import { ClinicalContextPanel } from './ClinicalContextPanel';
import { ProtocolPanel } from './ProtocolPanel';
import { ReviewPanel } from './ReviewPanel';
import { useCaseSession, type CaseSession } from './useCaseSession';
import styles from './Case.module.css';

const t = ru.caseView;

export interface CaseWorkstationProps {
  caseDoc: ClinicalCase;
  record: EcgRecord;
  protocolOptions: ProtocolOptions['lists'];
  mode: string;
  hintsEnabled?: boolean;
  /** Link of the page heading when the case is the whole page. */
  back?: { href: string; label: string };
  /** Answers given before: the case opens with its review. */
  answers?: CaseAnswers;
  /** The review opens later, after the whole session. */
  deferReview?: boolean;
  /** «Решить заново» in the review. A session counts the first answer to each of its cases, so it has none. */
  retryable?: boolean;
  onCompleted?: (result: CaseGradeResult, answers: CaseAnswers) => void;
  /** Shown after the answer: where to go next. */
  afterResult?: ReactNode;
  /** Prefix of the viewer test id: one page may show several cases in turn. */
  testIdPrefix?: string;
}

const filled = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : typeof value === 'object' && value !== null
      ? Object.values(value).some(filled)
      : value !== undefined && value !== null && value !== '';

/** Number of the first step without an answer: where the reader is now. */
function currentStep(
  caseDoc: ClinicalCase,
  { tasks, protocol }: CaseSession,
): { step: number; total: number } {
  const steps = protocolSteps(caseDoc);
  const answered = (responses: ProtocolResponses | CaseSession['tasks'], id: string) => filled(responses[id]);
  const open = steps.findIndex(
    (step) =>
      !step.tasks.some((task) => answered(tasks, task.task_id)) &&
      ![...step.graded, ...step.selfCheck].some((field) => answered(protocol, field.field_id)),
  );
  return { step: open < 0 ? steps.length : open + 1, total: steps.length };
}

/** One case: the ECG with its context, and the protocol that turns into the review after the answer. */
export function CaseWorkstation(props: CaseWorkstationProps) {
  const { caseDoc, record, protocolOptions, back, deferReview = false, retryable = true } = props;
  const { testIdPrefix = 'case' } = props;
  const { mode, hintsEnabled = false, answers, onCompleted } = props;
  const session = useCaseSession({ caseDoc, mode, hintsEnabled, answers, onCompleted });
  const { result, submit, answerMode } = session;
  const screen = useScreenSize();
  const [sheet, setSheet] = useState<SheetPosition>(answers ? 'half' : 'collapsed');
  const [evidence, setEvidence] = useState<EcgEvidence | null>(null);

  const measured = caseDoc.tasks.some((task) => task.type === 'numeric');
  const answered = result !== null;
  const revealed = answered && !deferReview;
  const { step, total } = currentStep(caseDoc, session);
  const title = revealed ? t.reviewPanel : answerMode === 'quick' ? t.quickPanel : t.panel;
  const sheetTitle = !answered && answerMode === 'stepwise' ? t.panelStep(step, total) : title;

  const onSubmit = () => {
    submit();
    setSheet('full');
  };
  const onRetry = () => {
    session.retry();
    setEvidence(null);
    setSheet('collapsed');
  };
  const onShow = (place: EcgEvidence) => {
    setEvidence(place);
    setSheet('collapsed');
  };

  return (
    <div className={styles.workstation} data-testid={tid('case-workstation')}>
      <div className={styles.main}>
        <CaseHeader caseDoc={caseDoc} back={back} />
        <ClinicalContextPanel context={caseDoc.clinical_context} answered={revealed} />
        <EcgViewer
          record={record}
          recommendedLead={measured ? caseDoc.focus?.lead : null}
          focus={caseDoc.focus}
          revealAnswers={revealed}
          evidence={evidence}
          onMeasure={session.setMeasurement}
          testId={`${testIdPrefix}-ecg`}
        />
        <p className="small muted" data-testid={tid('case-disclaimer')}>
          {caseDoc.disclaimer}
        </p>
      </div>
      <CasePanel
        screen={screen}
        title={title}
        sheetTitle={sheetTitle}
        position={sheet}
        onPositionChange={setSheet}
        action={
          !answered && (
            <Button variant="primary" onClick={onSubmit} data-testid={tid('submit-case')}>
              {t.submit}
            </Button>
          )
        }
      >
        {!answered && <ProtocolPanel caseDoc={caseDoc} options={protocolOptions} session={session} />}
        {answered && deferReview && (
          <div className="stack" role="status">
            <p>{t.submitted}</p>
            <div className="row">{props.afterResult}</div>
          </div>
        )}
        {revealed && (
          <ReviewPanel
            caseDoc={caseDoc}
            result={result}
            session={session}
            options={protocolOptions}
            onShow={onShow}
            onRetry={answers || !retryable ? null : onRetry}
          >
            {props.afterResult}
          </ReviewPanel>
        )}
      </CasePanel>
    </div>
  );
}
