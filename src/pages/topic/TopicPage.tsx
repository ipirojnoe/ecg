import { Fragment } from 'react';
import { buildHash, type PageProps } from '../../app/routes';
import { FootnoteList, FootnoteRefs, Footnotes } from '../../components/Footnotes';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { Disclosure } from '../../components/ui/Disclosure';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState, NotFoundState } from '../../components/ui/StateBlock';
import { leadLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { useKnowledge } from '../../medical/KnowledgeContext';
import type { Criterion, KnowledgeCard, TextBlock } from '../../medical/schemas';
import { tid } from '../../testing/testIds';
import { CriteriaTable } from './CriteriaTable';
import { TopicExamples } from './TopicExamples';

const t = ru.topic;

/** Statements of the article in the order of reading: it numbers the footnotes. */
const articleClaims = (card: KnowledgeCard, criteria: Criterion[]) => [
  ...[card.definition, card.mechanism, ...card.mandatory_features, ...card.additional_features].flatMap(
    (block) => block?.claim_ids ?? [],
  ),
  ...criteria.flatMap((criterion) => criterion.claim_ids),
  ...[
    ...card.criteria_limitations,
    ...card.recognition_algorithm,
    ...card.differential_diagnosis,
    ...card.common_mistakes,
    card.clinical_significance,
  ].flatMap((block) => block?.claim_ids ?? []),
  ...card.claim_ids,
];

function Paragraph({ block }: { block: TextBlock }) {
  return (
    <p className="prose">
      {`${block.text} `}
      <FootnoteRefs claimIds={block.claim_ids} />
    </p>
  );
}

function BlockList({ blocks, ordered = false }: { blocks: TextBlock[]; ordered?: boolean }) {
  const List = ordered ? 'ol' : 'ul';
  return (
    <List className="prose">
      {blocks.map((block) => (
        <li key={block.text}>
          {`${block.text} `}
          <FootnoteRefs claimIds={block.claim_ids} />
        </li>
      ))}
    </List>
  );
}

/** What else looks similar, with links to those topics. */
function Differential({ card, cards }: { card: KnowledgeCard; cards: KnowledgeCard[] }) {
  return (
    <Card title={t.differential} data-testid={tid('topic-differential')}>
      <ul className="prose">
        {card.differential_diagnosis.map((block) => (
          <li key={block.text}>
            {`${block.text} `}
            <FootnoteRefs claimIds={block.claim_ids} />{' '}
            {cards
              .filter((other) => other !== card && block.taxonomy_ids?.includes(other.taxonomy_id))
              .map((other) => (
                <Fragment key={other.taxonomy_id}>
                  <a className="small" href={buildHash('topic', { topicId: other.taxonomy_id })}>
                    {t.openTopic(other.name_ru)}
                  </a>{' '}
                </Fragment>
              ))}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Features({ card }: { card: KnowledgeCard }) {
  const groups = [
    { title: t.mandatory, blocks: card.mandatory_features },
    { title: t.additional, blocks: card.additional_features },
  ].filter(({ blocks }) => blocks.length > 0);
  if (groups.length === 0 && card.key_leads.length === 0) return null;
  return (
    <Card title={t.features}>
      {card.key_leads.length > 0 && <p>{t.keyLeads(card.key_leads.map(leadLabel))}</p>}
      {groups.map(({ title, blocks }) => (
        <div key={title} className="stack-sm">
          <h3>{title}</h3>
          <BlockList blocks={blocks} />
        </div>
      ))}
    </Card>
  );
}

function Article({
  card,
  cards,
  criteria,
}: {
  card: KnowledgeCard;
  cards: KnowledgeCard[];
  criteria: Criterion[];
}) {
  return (
    <>
      {card.definition && (
        <Card title={t.definition} data-testid={tid('topic-definition')}>
          <Paragraph block={card.definition} />
        </Card>
      )}
      {card.mechanism && (
        <Card title={t.mechanism}>
          <Paragraph block={card.mechanism} />
        </Card>
      )}
      <Features card={card} />
      {(criteria.length > 0 || card.criteria_limitations.length > 0) && (
        <Card title={t.criteria} data-testid={tid('topic-criteria')}>
          {criteria.length > 0 && <CriteriaTable criteria={criteria} />}
          {card.criteria_limitations.length > 0 && (
            <div className="stack-sm">
              <h3>{t.criteriaLimits}</h3>
              <BlockList blocks={card.criteria_limitations} />
            </div>
          )}
        </Card>
      )}
      {card.recognition_algorithm.length > 0 && (
        <Card title={t.algorithm} data-testid={tid('topic-algorithm')}>
          <BlockList blocks={card.recognition_algorithm} ordered />
        </Card>
      )}
      {card.differential_diagnosis.length > 0 && <Differential card={card} cards={cards} />}
      {card.common_mistakes.length > 0 && (
        <Card title={t.mistakes} data-testid={tid('topic-mistakes')}>
          <BlockList blocks={card.common_mistakes} />
        </Card>
      )}
      {card.clinical_significance && (
        <Card title={t.significance}>
          <Paragraph block={card.clinical_significance} />
        </Card>
      )}
      <TopicExamples card={card} />
    </>
  );
}

function Sources({ card }: { card: KnowledgeCard }) {
  return (
    <Card title={t.sources}>
      {card.claim_ids.length > 0 ? <FootnoteList /> : <p className="muted">{t.noSources}</p>}
      {card.evidence_limitations.length > 0 && (
        <Disclosure summary={t.evidenceLimits}>
          <ul className="prose">
            {card.evidence_limitations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Disclosure>
      )}
    </Card>
  );
}

export default function TopicPage({ params }: PageProps) {
  const { data, loading, reload } = useKnowledge();
  const back = { href: buildHash('reference'), label: t.back };
  if (loading) return <LoadingState label={ru.reference.loading} lines={8} />;
  if (!data) return <ErrorState message={ru.reference.loadError} onRetry={reload} />;
  const card = data.cards.find((c) => c.taxonomy_id === params.topicId);
  if (!card)
    return (
      <>
        <PageHeader title={ru.notFound.title} back={back} />
        <NotFoundState message={ru.notFound.topic} href={back.href} action={ru.notFound.toReference} />
      </>
    );
  const draft = card.verification_status === 'draft';
  const criteria = data.criteria.filter((c) => card.quantitative_criteria.includes(c.criterion_id));
  return (
    <Footnotes key={card.id} claimIds={articleClaims(card, criteria)}>
      <article className="stack-lg" data-testid={tid('reference-card')}>
        <PageHeader title={card.name_ru} back={back} lead={<span lang="en">{card.name_en}</span>}>
          <Badge tone={draft ? 'warning' : 'success'}>{draft ? t.draft : t.sourced}</Badge>
          <Badge>{ru.citation.notExpertReviewed}</Badge>
        </PageHeader>
        <div className="stack-sm">
          <p className="prose muted">{t.notice}</p>
          {card.synonyms.length > 0 && <p className="small muted">{t.synonyms(card.synonyms)}</p>}
          <p className="small muted">
            {card.section_title}
            {card.taxonomy_number !== null && `, ${t.number(card.taxonomy_number)}`}
          </p>
        </div>
        {draft ? (
          <Card data-testid={tid('draft-card-notice')}>
            <p>{t.draftNotice}</p>
          </Card>
        ) : (
          <Article card={card} cards={data.cards} criteria={criteria} />
        )}
        <Sources card={card} />
      </article>
    </Footnotes>
  );
}
