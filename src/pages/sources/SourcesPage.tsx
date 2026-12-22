import { useState } from 'react';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { Tabs } from '../../components/ui/Tabs';
import { sourceTitle } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { useKnowledge, type LoadedData } from '../../medical/KnowledgeContext';
import type { Claim, Source } from '../../medical/schemas';
import { tid } from '../../testing/testIds';
import { ClaimEntry, SourceEntry } from './SourceEntries';
import { authorsText } from './authors';

const t = ru.sources;

const contains = (query: string, texts: (string | null | undefined)[]) =>
  texts.some((text) => (text ?? '').toLowerCase().includes(query));

const sourceMatches = (query: string, s: Source) => contains(query, [s.title, s.id, s.doi, authorsText(s)]);

const claimMatches = (query: string, c: Claim) =>
  contains(query, [c.claim_id, c.quote, c.locator, c.document_title, c.source_id, c.doi]);

const GROUPS = ['russian', 'international', 'articles', 'educational', 'datasets'] as const;
type Group = (typeof GROUPS)[number];

const GROUP_OF_TYPE: Record<string, Group> = {
  journal_article: 'articles',
  educational_web: 'educational',
  dataset_documentation: 'datasets',
};

/** Publishers of the Russian guidelines: the rubricator of the Ministry of Health and the journal of the РКО. */
const RUSSIAN_GUIDELINES = /^https:\/\/(cr\.minzdrav\.gov\.ru|russjcardiol\.elpub\.ru)\//;

const groupOf = (source: Source): Group =>
  GROUP_OF_TYPE[source.type] ?? (RUSSIAN_GUIDELINES.test(source.url) ? 'russian' : 'international');

function SourceGroups({ sources, claims }: LoadedData) {
  return GROUPS.map((group) => {
    const members = sources.filter((source) => groupOf(source) === group);
    if (members.length === 0) return null;
    return (
      <section key={group} className="stack-sm">
        <h2>{`${t.groups[group]} `}</h2>
        <div className="rows">
          {members.map((source) => (
            <SourceEntry
              key={source.id}
              source={source}
              claims={claims.filter((claim) => claim.source_id === source.id)}
            />
          ))}
        </div>
      </section>
    );
  });
}

function Registry(data: LoadedData) {
  const { sources, claims } = data;
  const [tab, setTab] = useState<'sources' | 'claims'>('sources');
  const [query, setQuery] = useState('');
  const [sourceId, setSourceId] = useState('');
  const q = query.trim().toLowerCase();
  const claimCount = (id: string) => claims.filter((c) => c.source_id === id).length;
  const foundSources = sources.filter((s) => sourceMatches(q, s));
  const foundClaims = claims.filter((c) => (!sourceId || c.source_id === sourceId) && claimMatches(q, c));
  const found = tab === 'sources' ? foundSources.length : foundClaims.length;
  return (
    <Tabs
      label={t.tabs}
      value={tab}
      onChange={setTab}
      tabs={[
        { value: 'sources', label: t.sourcesTab(sources.length), testId: tid('tab-sources') },
        { value: 'claims', label: t.claimsTab(claims.length), testId: tid('tab-claims') },
      ]}
    >
      <div className="stack">
        <div className="filters">
          <SearchField
            label={t.search}
            value={query}
            onValueChange={setQuery}
            data-testid={tid('sources-search')}
          />
          {tab === 'claims' && (
            <Select label={t.bySource} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
              <option value="">{t.allSources}</option>
              {sources
                .filter((s) => claimCount(s.id) > 0)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {`${sourceTitle(s.title)} (${claimCount(s.id)})`}
                  </option>
                ))}
            </Select>
          )}
        </div>
        {found === 0 && <EmptyState message={t.empty} />}
        {tab === 'sources' ? (
          <SourceGroups {...data} sources={foundSources} />
        ) : (
          <div className="rows">
            {foundClaims.map((c) => (
              <ClaimEntry key={c.claim_id} claim={c} source={sources.find((s) => s.id === c.source_id)} />
            ))}
          </div>
        )}
      </div>
    </Tabs>
  );
}

export default function SourcesPage() {
  const { data, loading, error, reload } = useKnowledge();
  return (
    <>
      <PageHeader title={t.title} lead={data && t.lead(data.sources.length, data.claims.length)} />
      <p className="small muted prose">{t.copyright}</p>
      {loading && <LoadingState label={t.loading} lines={8} />}
      {error && <ErrorState message={t.loadError} onRetry={reload} />}
      {data && <Registry {...data} />}
    </>
  );
}
