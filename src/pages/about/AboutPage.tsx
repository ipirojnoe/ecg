import { version } from '../../../package.json';
import { buildHash } from '../../app/routes';
import { uniqueEcgCount } from '../../components/recordCount';
import { Card } from '../../components/ui/Card';
import { Disclosure } from '../../components/ui/Disclosure';
import { PageHeader } from '../../components/ui/PageHeader';
import { ScrollRegion } from '../../components/ui/ScrollRegion';
import { ErrorState, LoadingState } from '../../components/ui/StateBlock';
import { datasetLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { useAsync } from '../../hooks/useAsync';
import { loadCards, loadCaseIndex, loadSources } from '../../medical/loadData';
import type { CaseIndexEntry } from '../../medical/schemas';
import { tid } from '../../testing/testIds';

const t = ru.about;

function TextList({ items }: { items: readonly string[] }) {
  return (
    <ul className="prose">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function Datasets({ cases }: { cases: CaseIndexEntry[] }) {
  const ids = Array.from(new Set(cases.map((c) => c.dataset_id)));
  const rows = ids
    .map((id) => ({ id, count: uniqueEcgCount(cases.filter((c) => c.dataset_id === id)) }))
    .sort((a, b) => b.count - a.count);
  return (
    <div className="stack">
      <p>{t.originText(uniqueEcgCount(cases))}</p>
      <ScrollRegion className="narrow" label={t.origin}>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">{t.dataset}</th>
              <th scope="col">{t.recordCount}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, count }) => (
              <tr key={id}>
                <td>{datasetLabel(id)}</td>
                <td>{count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <p>
        <a href={buildHash('sources')}>{t.toSources}</a>
      </p>
    </div>
  );
}

const REVIEW_STATUSES = ['expert_reviewed', 'disputed', 'not_expert_reviewed'] as const;

/** How many cases a physician has checked: counted from the published data. */
function ExpertReview({ cases }: { cases: CaseIndexEntry[] }) {
  return (
    <div className="stack" data-testid={tid('about-review-status')}>
      <p>{t.reviewText}</p>
      <ScrollRegion className="narrow" label={t.review}>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">{t.reviewStatus}</th>
              <th scope="col">{t.caseCount}</th>
            </tr>
          </thead>
          <tbody>
            {REVIEW_STATUSES.map((status) => (
              <tr key={status}>
                <td>{t.reviewStatuses[status]}</td>
                <td>{cases.filter((c) => c.expert_review_status === status).length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </div>
  );
}

function Build() {
  const doc = useAsync(loadSources, []);
  const dates = doc.data?.sources.map((source) => source.access_date).sort();
  return (
    <Card title={t.build} data-testid={tid('about-build')}>
      <p>{t.buildText(version)}</p>
      {dates && <p>{t.dataDate(dates[dates.length - 1])}</p>}
    </Card>
  );
}

/** Topics of the reference that have no ECG in the open datasets: counted from the published data. */
function BlockedTopics() {
  const doc = useAsync(loadCards, []);
  const mandatory = doc.data?.cards.filter((card) => card.kind === 'mandatory') ?? [];
  const blocked = mandatory.filter((card) => card.related_cases.length === 0);
  return (
    <Card title={t.blocked} data-testid={tid('about-blocked-topics')}>
      {doc.loading && <LoadingState />}
      {doc.error && <ErrorState message={t.loadError} onRetry={doc.reload} />}
      {doc.data && (
        <div className="stack">
          <p className="prose">{t.blockedText(blocked.length, mandatory.length)}</p>
          <Disclosure summary={t.blockedList}>
            <ul>
              {blocked.map((card) => (
                <li key={card.taxonomy_id}>
                  <a href={buildHash('topic', { topicId: card.taxonomy_id })}>{card.name_ru}</a>
                </li>
              ))}
            </ul>
          </Disclosure>
        </div>
      )}
    </Card>
  );
}

export default function AboutPage() {
  const index = useAsync(loadCaseIndex, []);
  return (
    <>
      <PageHeader title={t.title} lead={t.lead} />
      <Card title={t.notDevice}>
        <p className="prose">{t.notDeviceText}</p>
      </Card>
      <Card title={t.origin}>
        {index.loading && <LoadingState />}
        {index.error && <ErrorState onRetry={index.reload} />}
        {index.data && <Datasets cases={index.data.cases} />}
      </Card>
      <Card title={t.tasks}>
        <TextList items={t.tasksText} />
      </Card>
      <Card title={t.limitations} data-testid={tid('about-limitations')}>
        <TextList items={t.limitationsText} />
      </Card>
      <Card title={t.review}>
        {index.loading && <LoadingState />}
        {index.error && <ErrorState onRetry={index.reload} />}
        {index.data && <ExpertReview cases={index.data.cases} />}
      </Card>
      <BlockedTopics />
      <Build />
    </>
  );
}
