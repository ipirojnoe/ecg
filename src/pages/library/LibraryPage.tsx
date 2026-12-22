import { useMemo, useState } from 'react';
import { buildHash, type PageProps } from '../../app/routes';
import { replaceHash } from '../../app/useHashRoute';
import { CaseRows } from '../../case/CaseRows';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { ru } from '../../copy/ru';
import { useAsync } from '../../hooks/useAsync';
import { loadCaseIndex, loadCurriculum, loadTaxonomy } from '../../medical/loadData';
import type { CaseIndexEntry } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import { caseSections, filtersQuery, findCases, readFilters, type FilterKey, type Filters } from './filters';
import { LibraryFilters } from './LibraryFilters';

const t = ru.library;

const unique = (values: string[]) => Array.from(new Set(values)).sort();

function Library({ cases, query }: { cases: CaseIndexEntry[]; query: URLSearchParams }) {
  const { progress } = useProgress();
  const [filters, setFilters] = useState(() => readFilters(query));
  const [resets, setResets] = useState(0);
  // Both only add names to the list: without them the library still works.
  const taxonomy = useAsync(loadTaxonomy, []);
  const needsModule = filters.module !== '';
  const curriculum = useAsync(async () => (needsModule ? loadCurriculum() : null), [needsModule]);
  const module = curriculum.data?.modules.find((m) => m.module_id === filters.module);

  const names = useMemo(
    () => new Map(taxonomy.data?.items.map((item) => [item.id, item.name_ru])),
    [taxonomy.data],
  );
  const topics = useMemo(
    () =>
      unique(cases.flatMap((c) => c.normalized_taxonomy_ids))
        .flatMap((id) => (names.has(id) ? [{ id, name: names.get(id)! }] : []))
        .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    [cases, names],
  );

  const change = (next: Filters) => {
    setFilters(next);
    replaceHash(buildHash('library', {}, filtersQuery(next)));
  };
  const reset = () => {
    change(readFilters(new URLSearchParams()));
    setResets((n) => n + 1);
  };
  const found = findCases(cases, filters, progress, module);
  return (
    <>
      <LibraryFilters
        filters={filters}
        onChange={(key: FilterKey, value) => change({ ...filters, [key]: value })}
        sections={unique(cases.flatMap(caseSections))}
        topics={topics}
        resets={resets}
      />
      {module && (
        <div className="row">
          <p>{t.ofModule(module.title)}</p>
          <Button variant="quiet" onClick={() => change({ ...filters, module: '' })}>
            {t.allCases}
          </Button>
        </div>
      )}
      <p className="muted" role="status" data-testid={tid('case-count')}>
        {t.count(found.length)}
      </p>
      {found.length > 0 ? (
        <CaseRows cases={found} topicNames={names} testId="library-result-{caseId}" />
      ) : (
        <EmptyState message={t.empty}>
          <Button onClick={reset} data-testid={tid('library-reset')}>
            {t.reset}
          </Button>
        </EmptyState>
      )}
    </>
  );
}

export default function LibraryPage({ query }: PageProps) {
  const index = useAsync(loadCaseIndex, []);
  return (
    <>
      <PageHeader
        title={t.title}
        lead={t.lead}
        back={{ href: buildHash('practice'), label: ru.session.back }}
      />
      {index.loading && <LoadingState lines={8} />}
      {index.error && <ErrorState message={t.loadError} onRetry={index.reload} />}
      {/* A link with other filters opens the library anew. */}
      {index.data && <Library key={query.toString()} cases={index.data.cases} query={query} />}
    </>
  );
}
