import { useState } from 'react';
import { buildHash } from '../../app/routes';
import { Badge } from '../../components/ui/Badge';
import { Button, LinkButton } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { ru } from '../../copy/ru';
import { useScreenSize } from '../../hooks/useMediaQuery';
import { useKnowledge } from '../../medical/KnowledgeContext';
import type { KnowledgeCard } from '../../medical/schemas';
import { tid } from '../../testing/testIds';
import styles from './ReferencePage.module.css';

const t = ru.reference;

/** Topics are found by their name in both languages, by a synonym and by the number of the classifier. */
function matches(card: KnowledgeCard, query: string): boolean {
  const q = query.trim().toLowerCase();
  return [card.name_ru, card.name_en, card.taxonomy_id, ...card.synonyms].some((text) =>
    text.toLowerCase().includes(q),
  );
}

function TopicLink({ card }: { card: KnowledgeCard }) {
  const examples = card.related_cases.length;
  return (
    <a
      className={styles.topic}
      href={buildHash('topic', { topicId: card.taxonomy_id })}
      data-testid={tid('reference-item-{taxonomyId}', { taxonomyId: card.taxonomy_id })}
    >
      <span className={styles.name}>{`${card.name_ru} `}</span>
      <span className="small muted" lang="en">
        {`${card.name_en} `}
      </span>
      <span className="small muted">
        {card.verification_status === 'draft' ? (
          <Badge tone="warning">{ru.topic.draft}</Badge>
        ) : examples > 0 ? (
          `${t.examples(examples)} `
        ) : (
          <Badge tone="warning">{`${t.blocked} `}</Badge>
        )}
      </span>
    </a>
  );
}

interface SectionChoice {
  id: string;
  title: string;
  count: number;
}

interface SectionsProps {
  sections: SectionChoice[];
  value: string;
  onChange: (section: string) => void;
}

/** Sections of the classifier: a list at the side on a wide screen, a menu on a narrow one. */
function Sections({ sections, value, onChange }: SectionsProps) {
  const wide = useScreenSize() === 'desktop';
  if (!wide)
    return (
      <Select label={t.section} value={value} onChange={(e) => onChange(e.target.value)}>
        {sections.map(({ id, title, count }) => (
          <option key={id} value={id}>
            {`${title} (${count})`}
          </option>
        ))}
      </Select>
    );
  return (
    <div className={styles.sections} role="group" aria-label={t.section}>
      {sections.map(({ id, title, count }) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>
          <span>{title}</span> <span className="muted">{count}</span>
        </button>
      ))}
    </div>
  );
}

function Topics({ cards }: { cards: KnowledgeCard[] }) {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('');
  const matching = cards.filter((card) => matches(card, query));
  const titles = new Map(cards.map((card) => [card.section, card.section_title]));
  const sections = Array.from(titles, ([id, title]) => ({
    id,
    title,
    topics: matching.filter((card) => card.section === id),
  }));
  const shown = sections.filter(({ id, topics }) => topics.length > 0 && (!section || id === section));
  const count = shown.reduce((sum, { topics }) => sum + topics.length, 0);
  return (
    <div className={styles.layout}>
      <Sections
        sections={[
          { id: '', title: t.allSections, count: matching.length },
          ...sections.map(({ id, title, topics }) => ({ id, title, count: topics.length })),
        ]}
        value={section}
        onChange={setSection}
      />
      <div className="stack-lg">
        <div className="stack-sm">
          <SearchField
            label={t.search}
            placeholder={t.searchPlaceholder}
            value={query}
            onValueChange={setQuery}
            data-testid={tid('reference-search')}
          />
          <p className="muted" role="status" data-testid={tid('reference-count')}>
            {t.count(count, cards.length)}
          </p>
        </div>
        {count === 0 && (
          <EmptyState message={t.empty}>
            <Button
              onClick={() => {
                setQuery('');
                setSection('');
              }}
            >
              {t.reset}
            </Button>
          </EmptyState>
        )}
        {shown.map(({ id, title, topics }) => (
          <section key={id} className="stack">
            <h2>{`${title} `}</h2>
            <div className="grid-3">
              {topics.map((card) => (
                <TopicLink key={card.taxonomy_id} card={card} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export default function ReferencePage() {
  const { data, loading, error, reload } = useKnowledge();
  const mandatory = data?.cards.filter((card) => card.kind === 'mandatory').length ?? 0;
  return (
    <>
      <PageHeader
        title={t.title}
        tabTitle={ru.shell.routes.reference}
        lead={data && t.lead(mandatory, data.cards.length - mandatory)}
      >
        <LinkButton href={buildHash('sources')}>{t.allSources}</LinkButton>
      </PageHeader>
      {loading && <LoadingState label={t.loading} lines={8} />}
      {error && <ErrorState message={t.loadError} onRetry={reload} />}
      {data && <Topics cards={data.cards} />}
    </>
  );
}
