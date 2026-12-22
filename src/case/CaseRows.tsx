import { caseHash } from '../app/routes';
import { Badge, DifficultyBadge } from '../components/ui/Badge';
import { LinkButton } from '../components/ui/Button';
import { ru } from '../copy/ru';
import type { CaseIndexEntry } from '../medical/schemas';
import { useProgress } from '../state/ProgressContext';
import { tid, type TestIdPattern } from '../testing/testIds';

const t = ru.caseRow;

interface CaseRowsProps {
  cases: CaseIndexEntry[];
  /** Names of the topics by their id. Without them the answer of a solved case is not shown. */
  topicNames?: ReadonlyMap<string, string>;
  testId: Extract<TestIdPattern, 'library-result-{caseId}' | 'recommended-case-{caseId}'>;
}

/** List of cases to open. Topics are named only after the case is solved: before that they are the answer. */
export function CaseRows({ cases, topicNames, testId }: CaseRowsProps) {
  const { progress } = useProgress();
  return (
    <ul className="rows">
      {cases.map((c) => {
        const result = progress.cases[c.case_id];
        const names = c.normalized_taxonomy_ids.flatMap((id) => topicNames?.get(id) ?? []);
        return (
          <li key={c.case_id} data-testid={tid(testId, { caseId: c.case_id })}>
            <div className="stack-sm">
              <div className="row">
                <strong>{`${c.title} `}</strong>
                <DifficultyBadge difficulty={c.difficulty} />
                {result && (
                  <Badge tone={result.passed ? 'success' : 'warning'}>
                    {result.passed ? t.solved : t.withErrors}
                  </Badge>
                )}
              </div>
              <p className="small muted">
                {[ru.recordFacts(c), c.has_measurements && t.measurements].filter(Boolean).join(', ')}
              </p>
              {result && topicNames && topicNames.size > 0 && <p className="small">{t.topics(names)}</p>}
            </div>
            <LinkButton href={caseHash(c.case_id)} aria-label={`${t.open} ${c.title}`}>
              {t.open}
            </LinkButton>
          </li>
        );
      })}
    </ul>
  );
}
