import { useMemo, useState } from 'react';
import { buildHash, type PageProps } from '../../app/routes';
import { replaceHash } from '../../app/useHashRoute';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { Select } from '../../components/ui/Select';
import { ErrorState, LoadingState, NotFoundState } from '../../components/ui/StateBlock';
import { difficultyLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { EcgViewer } from '../../ecg/viewer/EcgViewer';
import type { SharedScale } from '../../ecg/viewer/useViewerState';
import { useAsync } from '../../hooks/useAsync';
import { loadCase, loadCaseIndex, loadEcgRecord, loadTaxonomy } from '../../medical/loadData';
import type { CaseIndexEntry } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';

const t = ru.compare;

type Side = 'a' | 'b';

function CompareEcg({ caseId, side, scale }: { caseId: string; side: Side; scale: SharedScale }) {
  const loaded = useAsync(async () => {
    const caseDoc = await loadCase(caseId);
    return { focus: caseDoc.focus, record: await loadEcgRecord(caseDoc.ecg_id) };
  }, [caseId]);
  if (loaded.loading) return <LoadingState label={ru.caseView.loadingRecord} lines={6} />;
  if (!loaded.data) return <ErrorState message={ru.caseView.recordError} onRetry={loaded.reload} />;
  return <EcgViewer {...loaded.data} compact scale={scale} testId={`compare-ecg-${side}`} />;
}

interface PanelProps {
  side: Side;
  caseId: string;
  cases: CaseIndexEntry[];
  /** Text of a record in the list. */
  labelOf: (entry: CaseIndexEntry) => string;
  scale: SharedScale;
  onSelect: (caseId: string) => void;
}

function ComparePanel({ side, caseId, cases, labelOf, scale, onSelect }: PanelProps) {
  const entry = cases.find((c) => c.case_id === caseId);
  return (
    <Card title={side === 'a' ? t.panelA : t.panelB} data-testid={tid('compare-panel-{side}', { side })}>
      <div className="stack">
        <Select
          label={side === 'a' ? t.first : t.second}
          value={entry ? caseId : ''}
          onChange={(e) => onSelect(e.target.value)}
          data-testid={side === 'a' ? tid('compare-select-a') : tid('compare-select-b')}
        >
          {!entry && (
            <option value="" disabled>
              {t.empty}
            </option>
          )}
          {cases.map((c) => (
            <option key={c.case_id} value={c.case_id}>
              {labelOf(c)}
            </option>
          ))}
        </Select>
        {entry ? (
          <CompareEcg key={caseId} caseId={caseId} side={side} scale={scale} />
        ) : (
          <NotFoundState
            message={ru.notFound.case}
            href={buildHash('library')}
            action={ru.notFound.toLibrary}
          />
        )}
      </div>
    </Card>
  );
}

function Comparison({ cases, query }: { cases: CaseIndexEntry[]; query: URLSearchParams }) {
  const { settings, cases: solved } = useProgress().progress;
  const [scale, setScale] = useState({ speed: settings.defaultSpeed, gain: settings.defaultGain });
  const shared = useMemo<SharedScale>(
    () => ({ ...scale, onChange: (change) => setScale((now) => ({ ...now, ...change })) }),
    [scale],
  );
  // Names of the topics are the answer, so only solved cases show them.
  const taxonomy = useAsync(loadTaxonomy, []);
  const labelOf = (entry: CaseIndexEntry) => {
    const names =
      entry.case_id in solved
        ? entry.normalized_taxonomy_ids.flatMap(
            (id) => taxonomy.data?.items.find((item) => item.id === id)?.name_ru ?? [],
          )
        : [];
    const name = `${entry.title}, ${difficultyLabel(entry.difficulty).toLowerCase()}`;
    return names.length > 0 ? `${name}: ${names.join(', ')}` : name;
  };
  const ordered = useMemo(() => [...cases].sort((a, b) => a.display_number - b.display_number), [cases]);
  const [selected, setSelected] = useState<Record<Side, string>>(() => {
    const a = query.get('a') ?? ordered[0].case_id;
    return { a, b: query.get('b') ?? ordered.find((c) => c.case_id !== a)!.case_id };
  });
  const select = (side: Side) => (caseId: string) => {
    const next = { ...selected, [side]: caseId };
    setSelected(next);
    // The address always describes the open pair, so it can be copied or reloaded.
    replaceHash(buildHash('compare', {}, next));
  };
  return (
    <div className="stack-lg">
      {(['a', 'b'] as const).map((side) => (
        <ComparePanel
          key={side}
          side={side}
          caseId={selected[side]}
          cases={ordered}
          labelOf={labelOf}
          scale={shared}
          onSelect={select(side)}
        />
      ))}
    </div>
  );
}

export default function ComparePage({ query }: PageProps) {
  const index = useAsync(loadCaseIndex, []);
  return (
    <>
      <PageHeader
        title={t.title}
        lead={t.lead}
        back={{ href: buildHash('practice'), label: ru.session.back }}
      />
      {index.loading && <LoadingState lines={8} />}
      {index.error && <ErrorState message={ru.library.loadError} onRetry={index.reload} />}
      {index.data && <Comparison cases={index.data.cases} query={query} />}
    </>
  );
}
