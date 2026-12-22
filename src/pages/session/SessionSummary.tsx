import { useState } from 'react';
import { buildHash } from '../../app/routes';
import { CaseLoader } from '../../case/CaseLoader';
import { Badge } from '../../components/ui/Badge';
import { Button, LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ScrollRegion } from '../../components/ui/ScrollRegion';
import { formatPercent } from '../../copy/format';
import { modeLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import type { SolvedCase } from '../../education/progress';
import { sessionTotals } from '../../education/sessionResult';
import type { CaseIndexEntry } from '../../medical/schemas';
import { tid } from '../../testing/testIds';
import type { RunnerMode } from './useSession';
import styles from './SessionSummary.module.css';

const t = ru.session;

interface SessionSummaryProps {
  mode: RunnerMode;
  queue: CaseIndexEntry[];
  solved: SolvedCase[];
  endedEarly: boolean;
  back: { href: string; label: string };
  onRestart: () => void;
}

export function SessionSummary(props: SessionSummaryProps) {
  const { mode, queue, solved, endedEarly, back, onRestart } = props;
  const [reviewed, setReviewed] = useState<SolvedCase | null>(null);
  const totals = sessionTotals(solved);
  const titleOf = (caseId: string) => queue.find((c) => c.case_id === caseId)?.title ?? '';

  if (reviewed)
    return (
      <div className="stack-lg">
        <PageHeader title={t.reviewTitle(titleOf(reviewed.caseId))}>
          <Button onClick={() => setReviewed(null)} data-testid={tid('session-back-to-summary')}>
            {t.toSummary}
          </Button>
        </PageHeader>
        <CaseLoader
          caseId={reviewed.caseId}
          mode={mode}
          answers={reviewed.answers}
          testIdPrefix={`session-${mode}-review`}
        />
      </div>
    );

  return (
    <div className="stack-lg" data-testid={tid('session-summary')}>
      <PageHeader
        title={t.summaryTitle(modeLabel(mode))}
        lead={endedEarly ? t.endedEarly(solved.length, queue.length) : t.summaryLead}
        back={back}
      />
      <Card>
        <div className="stack">
          <div className="row">
            <strong className={styles.percentage} data-testid={tid('session-percentage')}>
              {formatPercent(totals.percentage)}
            </strong>
            {!endedEarly && (
              <Badge tone={totals.passed ? 'success' : 'warning'}>
                {totals.passed ? t.passed : t.failed}
              </Badge>
            )}
            <span className="muted">{t.total(ru.common.points(totals.score, totals.maxScore))}</span>
          </div>
          <ScrollRegion label={t.tableLabel}>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">{t.columns.case}</th>
                  <th scope="col">{ru.common.columns.score}</th>
                  <th scope="col">{t.columns.percent}</th>
                  <th scope="col">{ru.common.columns.outcome}</th>
                  <th scope="col">{t.columns.review}</th>
                </tr>
              </thead>
              <tbody>
                {solved.map((item) => (
                  <tr key={item.caseId}>
                    <td>{titleOf(item.caseId)}</td>
                    <td>{ru.common.points(item.score, item.maxScore)}</td>
                    <td>{formatPercent(item.percentage)}</td>
                    <td>
                      <Badge tone={item.passed ? 'success' : 'warning'}>
                        {item.passed ? ru.common.pass : ru.common.fail}
                      </Badge>
                    </td>
                    <td>
                      <Button
                        aria-label={t.openReviewLabel(titleOf(item.caseId))}
                        onClick={() => setReviewed(item)}
                        data-testid={tid('session-review-{caseId}', { caseId: item.caseId })}
                      >
                        {t.openReview}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
          <div className="row">
            <Button onClick={onRestart} data-testid={tid('session-again')}>
              {t.again}
            </Button>
            <LinkButton href={buildHash('history')}>{t.history}</LinkButton>
            <LinkButton variant="quiet" href={buildHash('practice')}>
              {t.otherModes}
            </LinkButton>
          </div>
        </div>
      </Card>
    </div>
  );
}
