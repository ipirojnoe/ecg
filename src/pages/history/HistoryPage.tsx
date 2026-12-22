import { Fragment, useState, type ReactNode } from 'react';
import { buildHash, caseHash } from '../../app/routes';
import { Badge } from '../../components/ui/Badge';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ScrollRegion } from '../../components/ui/ScrollRegion';
import { Select } from '../../components/ui/Select';
import { EmptyState } from '../../components/ui/StateBlock';
import { formatDate, formatPercent, noBreak } from '../../copy/format';
import { modeLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { useAsync } from '../../hooks/useAsync';
import { loadCaseIndex } from '../../medical/loadData';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';

const t = ru.history;
const common = ru.common.columns;

interface HistoryTableProps {
  label: string;
  columns: string[];
  testId: string;
  /** Rows of the body. */
  children: ReactNode;
}

function HistoryTable({ label, columns, testId, children }: HistoryTableProps) {
  return (
    <ScrollRegion label={label}>
      <table className="table" data-testid={testId}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </ScrollRegion>
  );
}

function PassBadge({ passed }: { passed: boolean }) {
  return <Badge tone={passed ? 'success' : 'warning'}>{passed ? ru.common.pass : ru.common.fail}</Badge>;
}

export default function HistoryPage() {
  const { sessions: allSessions, cases } = useProgress().progress;
  const index = useAsync(loadCaseIndex, []);
  const [mode, setMode] = useState('');
  const ofMode = (value: string) => !mode || value === mode;
  const sessions = allSessions.filter((s) => ofMode(s.mode));
  const solved = Object.entries(cases)
    .filter(([, entry]) => ofMode(entry.lastMode))
    .sort(([, a], [, b]) => b.lastAt.localeCompare(a.lastAt));
  const modes = [
    ...new Set([...allSessions.map((s) => s.mode), ...Object.values(cases).map((c) => c.lastMode)]),
  ];
  // While the index is loading (or if it is not available) the identifier still tells the records apart.
  const titleOf = (id: string) => noBreak(index.data?.cases.find((c) => c.case_id === id)?.title ?? id);
  return (
    <>
      <PageHeader title={t.title} lead={t.lead} back={{ href: buildHash('progress'), label: t.back }} />
      {modes.length > 1 && (
        <div className="row">
          <Select
            inline
            label={t.filter}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            data-testid={tid('history-mode')}
          >
            <option value="">{t.allModes}</option>
            {modes.map((value) => (
              <option key={value} value={value}>
                {modeLabel(value)}
              </option>
            ))}
          </Select>
        </div>
      )}
      <Card title={t.sessions}>
        {sessions.length === 0 && mode !== '' ? (
          <p className="muted">{t.noneOfMode}</p>
        ) : sessions.length === 0 ? (
          <EmptyState message={t.noSessions}>
            <LinkButton href={buildHash('practice')}>{t.toPractice}</LinkButton>
          </EmptyState>
        ) : (
          <HistoryTable
            label={t.sessions}
            testId={tid('progress-history-table')}
            columns={[common.date, common.mode, t.columns.ecg, common.score, common.result, common.outcome]}
          >
            {sessions.map((s) => (
              <tr key={s.id}>
                <td>{formatDate(s.date)}</td>
                <td>{modeLabel(s.mode)}</td>
                <td>
                  {s.caseIds.map((id, i) => (
                    <Fragment key={id}>
                      {i > 0 && ', '}
                      {id in cases ? <a href={caseHash(id, 'review')}>{titleOf(id)}</a> : titleOf(id)}
                    </Fragment>
                  ))}
                </td>
                <td>{ru.common.points(s.score, s.maxScore)}</td>
                <td>{formatPercent(s.percentage)}</td>
                <td>
                  <PassBadge passed={s.passed} />
                </td>
              </tr>
            ))}
          </HistoryTable>
        )}
      </Card>
      <Card title={t.cases}>
        {solved.length === 0 ? (
          <p className="muted">{mode ? t.noneOfMode : t.noCases}</p>
        ) : (
          <HistoryTable
            label={t.cases}
            testId={tid('history-cases-table')}
            columns={[
              t.columns.ecg,
              common.date,
              common.mode,
              t.columns.attempts,
              t.columns.best,
              t.columns.last,
              common.outcome,
            ]}
          >
            {solved.map(([caseId, entry]) => (
              <tr key={caseId}>
                <td>
                  <a href={caseHash(caseId, 'review')}>{titleOf(caseId)}</a>
                </td>
                <td>{formatDate(entry.lastAt)}</td>
                <td>{modeLabel(entry.lastMode)}</td>
                <td>{entry.attempts}</td>
                <td>{t.casePoints(entry.bestScore)}</td>
                <td>{t.casePoints(entry.lastScore)}</td>
                <td>
                  <PassBadge passed={entry.passed} />
                </td>
              </tr>
            ))}
          </HistoryTable>
        )}
      </Card>
    </>
  );
}
