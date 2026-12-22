import { Disclosure } from '../components/ui/Disclosure';
import { ScrollRegion } from '../components/ui/ScrollRegion';
import { ru } from '../copy/ru';
import type { ClinicalCase } from '../medical/schemas';
import { tid } from '../testing/testIds';
import styles from './Case.module.css';

const t = ru.review;

/** Labels as the data set publishes them, with the topics they are mapped to and the criteria of the tasks. */
export function DatasetLabels({ caseDoc }: { caseDoc: ClinicalCase }) {
  const notes = caseDoc.normalized_diagnoses.filter((topic) => topic.limitation_note);
  const criteria = [...new Set(caseDoc.tasks.flatMap((task) => task.criteria_ids))];
  return (
    <Disclosure
      className="small"
      summary={t.technical}
      data-provenance="true"
      data-testid={tid('case-dataset-labels')}
    >
      <p>{caseDoc.source_labels_note}</p>
      <ul>
        {caseDoc.normalized_diagnoses.map((topic) => (
          <li key={topic.taxonomy_id}>
            {t.mappedTopic(topic.name_ru, topic.taxonomy_id, topic.source_label)}
          </li>
        ))}
      </ul>
      {criteria.length > 0 && <p>{t.criteria(criteria)}</p>}
      <ScrollRegion label={t.technical} className={styles.rawScroll}>
        <pre className={styles.rawLabels}>{JSON.stringify(caseDoc.raw_labels, null, 2)}</pre>
      </ScrollRegion>
      {notes.length > 0 && (
        <>
          <p className="muted">{t.mappingNotes}</p>
          <ul data-testid={tid('mapping-notes')}>
            {notes.map((topic) => (
              <li key={topic.taxonomy_id}>
                {topic.name_ru}: <span lang="en">{topic.limitation_note}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Disclosure>
  );
}
