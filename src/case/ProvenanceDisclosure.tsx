import { ru } from '../copy/ru';
import type { ClinicalCase } from '../medical/schemas';
import { tid } from '../testing/testIds';
import styles from './Case.module.css';

const t = ru.caseView;

/** Where the record comes from: the only place before the answer where technical data may stand. */
export function ProvenanceDisclosure({ caseDoc }: { caseDoc: ClinicalCase }) {
  const { provenance } = caseDoc;
  const sourceUrl = String(provenance.source_url);
  return (
    <div className={styles.provenance} data-provenance="true" data-testid={tid('case-provenance')}>
      <ul className="small break-anywhere">
        <li>{t.dataset(caseDoc.dataset_id, caseDoc.dataset_version)}</li>
        <li>{t.originalId(String(provenance.original_id))}</li>
        <li>{t.doi(String(provenance.dataset_doi))}</li>
        <li>
          {t.sourceRecord}{' '}
          <a href={sourceUrl} target="_blank" rel="noreferrer noopener">
            {sourceUrl}
          </a>
        </li>
        <li>{t.license(String(provenance.license))}</li>
        <li>{t.checksum(String(provenance.prepared_signal_sha256))}</li>
        <li>{t.annotationSource(String(provenance.annotation_source ?? t.noAnnotations))}</li>
      </ul>
    </div>
  );
}
