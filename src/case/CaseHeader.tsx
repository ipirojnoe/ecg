import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { DifficultyBadge } from '../components/ui/Badge';
import { PageHeader } from '../components/ui/PageHeader';
import { ru } from '../copy/ru';
import type { ClinicalCase } from '../medical/schemas';
import { tid } from '../testing/testIds';
import { ExpertStatus } from './ExpertStatus';
import { ProvenanceDisclosure } from './ProvenanceDisclosure';
import styles from './Case.module.css';

const t = ru.caseView;

interface CaseHeaderProps {
  caseDoc: ClinicalCase;
  /** The case is the page itself: its number is the page heading. Otherwise the session has its own heading. */
  back?: { href: string; label: string };
}

export function CaseHeader({ caseDoc, back }: CaseHeaderProps) {
  const [open, setOpen] = useState(false);
  const badges = (
    <>
      <DifficultyBadge difficulty={caseDoc.difficulty} />
      <ExpertStatus status={caseDoc.expert_review_status} />
    </>
  );
  return (
    <div className="stack-sm" data-testid={tid('case-header')}>
      {back ? (
        <PageHeader title={caseDoc.title} back={back}>
          {badges}
        </PageHeader>
      ) : (
        <div className="row-between">
          <h2>{caseDoc.title}</h2>
          <div className="row">{badges}</div>
        </div>
      )}
      <div className="row-between">
        <p className="muted">{ru.recordFacts(caseDoc.ecg_summary)}</p>
        <Button
          variant="quiet"
          className={styles.provenanceToggle}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {t.provenance}
        </Button>
      </div>
      {open && <ProvenanceDisclosure caseDoc={caseDoc} />}
    </div>
  );
}
