import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { buildHash } from '../app/routes';
import { FootnoteList, Footnotes } from '../components/Footnotes';
import { Badge } from '../components/ui/Badge';
import { Button, LinkButton } from '../components/ui/Button';
import { Disclosure } from '../components/ui/Disclosure';
import { ru } from '../copy/ru';
import type { EcgEvidence } from '../ecg/evidence';
import type { CaseGradeResult } from '../education/grading';
import { useAnnotationsAttempt } from '../hooks/useAnnotationsAttempt';
import { useAsync } from '../hooks/useAsync';
import { loadAnnotations } from '../medical/loadData';
import type { ClinicalCase, ProtocolOptions } from '../medical/schemas';
import { tid } from '../testing/testIds';
import { DatasetLabels } from './DatasetLabels';
import { caseEvidence } from './evidence';
import { MachineStatements } from './MachineStatements';
import { ReviewProtocol } from './ReviewProtocol';
import { ReviewTask } from './ReviewTask';
import type { CaseSession } from './useCaseSession';
import styles from './Case.module.css';

const t = ru.review;

/** Statements behind the review in the order of reading: it numbers the footnotes. */
function reviewClaims({ tasks, claim_ids: caseClaims }: ClinicalCase): string[] {
  const ofTask = tasks.flatMap((task) => [
    ...task.claim_ids,
    ...[...(task.options ?? []), ...(task.groups ?? []).flatMap((g) => g.options)].flatMap(
      (option) => option.rationale.claim_ids,
    ),
  ]);
  return [...ofTask, ...caseClaims];
}

function Summary({ caseDoc, result, session }: ReviewPartProps & { session: CaseSession }) {
  const { seconds, hintsUsed } = session;
  return (
    <div className="stack-sm" data-testid={tid('review-summary')}>
      <div className="row-between">
        <div>
          <h2 className="small muted">{t.title}</h2>
          <p className={styles.score} data-testid={tid('result-percentage')}>
            {t.percent(result.percentage)}
          </p>
        </div>
        <Badge tone={result.passedFlag ? 'success' : 'warning'} data-testid={tid('result-status')}>
          {result.passedFlag ? t.pass : t.fail}
        </Badge>
      </div>
      <div className="small muted">
        <p>{t.score(result.totalScore, result.maxScore, caseDoc.passing_score)}</p>
        <p>{t.counts(result.correctTaskCount, result.partialTaskCount, result.failedTaskCount)}</p>
        {(seconds !== null || hintsUsed > 0) && (
          <p>
            {[seconds !== null && t.time(seconds), hintsUsed > 0 && t.hints(hintsUsed)]
              .filter(Boolean)
              .join('. ')}
          </p>
        )}
      </div>
    </div>
  );
}

interface ReviewPartProps {
  caseDoc: ClinicalCase;
  result: CaseGradeResult;
}

function Explanation({ caseDoc }: { caseDoc: ClinicalCase }) {
  const topics = caseDoc.normalized_diagnoses;
  return (
    <div className="stack-sm" data-testid={tid('case-explanation')}>
      <h3>{t.explanation}</h3>
      <p>
        <strong>{t.topics}</strong>{' '}
        {topics.length === 0
          ? t.noTopics
          : topics.map((topic, i) => (
              <span key={topic.taxonomy_id}>
                {i > 0 && '; '}
                <a href={buildHash('topic', { topicId: topic.taxonomy_id })}>{topic.name_ru}</a>
              </span>
            ))}
      </p>
      {caseDoc.section_titles.length > 0 && (
        <p>
          <strong>{t.sections}</strong> {caseDoc.section_titles.join('; ')}
        </p>
      )}
      <Disclosure className="small" summary={t.limitations} data-testid={tid('case-limitations')}>
        <ul>
          {caseDoc.limitations.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </Disclosure>
    </div>
  );
}

interface ReviewPanelProps extends ReviewPartProps {
  session: CaseSession;
  options: ProtocolOptions['lists'];
  onShow: (evidence: EcgEvidence) => void;
  onRetry: (() => void) | null;
  /** Next step: links, or the button of the session. */
  children?: ReactNode;
}

export function ReviewPanel(props: ReviewPanelProps) {
  const { caseDoc, result, session, options, onShow, onRetry, children } = props;
  const ref = useRef<HTMLElement | null>(null);
  // Loaded again when the viewer retries them after a failure.
  const [attempt] = useAnnotationsAttempt(caseDoc.ecg_id);
  const annotations = useAsync(() => loadAnnotations(caseDoc.ecg_id), [caseDoc.ecg_id, attempt]);
  const evidence = useMemo(() => caseEvidence(caseDoc, annotations.data), [caseDoc, annotations.data]);
  const claimIds = useMemo(() => reviewClaims(caseDoc), [caseDoc]);
  const show = { evidence, onShow };
  const [topic] = caseDoc.normalized_diagnoses;

  // The review takes the place of the form: bring it into view for the eyes and for screen readers.
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'start' });
    ref.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section ref={ref} className={styles.review} tabIndex={-1} data-testid={tid('case-review')}>
      <Footnotes claimIds={claimIds}>
        <div className="stack" data-testid={tid('results-screen')}>
          <Summary caseDoc={caseDoc} result={result} session={session} />
          <div className="row">
            {children}
            <LinkButton
              href={topic ? buildHash('topic', { topicId: topic.taxonomy_id }) : buildHash('learn')}
              data-testid={tid('case-to-theory')}
            >
              {ru.caseView.toTheory}
            </LinkButton>
            {onRetry && (
              <Button onClick={onRetry} data-testid={tid('case-retry')}>
                {ru.caseView.retry}
              </Button>
            )}
          </div>
          {caseDoc.expert_review_status === 'disputed' && caseDoc.review_note && (
            <div className={styles.disputed}>
              <strong>{t.disputedTitle}</strong>
              <p>{caseDoc.review_note}</p>
            </div>
          )}
          {caseDoc.tasks.map((task, i) => (
            <ReviewTask key={task.task_id} task={task} result={result.taskResults[i]} show={show} />
          ))}
          {result.protocol && (
            <ReviewProtocol
              caseDoc={caseDoc}
              grades={result.protocol}
              answers={session.protocol}
              options={options}
              show={show}
            />
          )}
          <MachineStatements statements={caseDoc.machine_statements} />
          <Explanation caseDoc={caseDoc} />
          <DatasetLabels caseDoc={caseDoc} />
          <FootnoteList title={<h3>{`${ru.citation.sources} `}</h3>} />
        </div>
      </Footnotes>
    </section>
  );
}
