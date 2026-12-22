import type { ReactNode } from 'react';
import { citation } from '../../copy/ru/common';
import type { Claim } from '../../medical/schemas';
import { Badge } from './Badge';
import styles from './Citation.module.css';

interface CitationProps {
  claim: Claim;
  /** Name of the source; not needed inside its own entry. */
  title?: ReactNode;
  testId?: string;
}

/** One source statement: what it is, the exact quote, where it stands and who has (not) checked it. */
export function Citation({ claim, title, testId }: CitationProps) {
  return (
    <article className={styles.claim} data-testid={testId}>
      <div className="row-between">
        {title && <strong>{title}</strong>}
        <Badge>{citation.notExpertReviewed}</Badge>
      </div>
      <blockquote className={styles.quote}>«{claim.quote}»</blockquote>
      <p className="muted">
        {citation.locator(claim.locator)}
        {claim.retrieved_date && `. ${citation.retrieved(claim.retrieved_date)}`}
        {claim.doi && `. DOI ${claim.doi}`}
      </p>
      <div className="row">
        <a href={claim.url} target="_blank" rel="noreferrer noopener">
          {citation.open}
        </a>
        <span className="muted">
          {claim.verification_status === 'source_verified_by_automation'
            ? citation.quoteChecked
            : citation.quoteNotChecked}
        </span>
      </div>
      {claim.applicability_limits && (
        <p className="muted">
          {citation.limits} <span lang="en">{claim.applicability_limits}</span>
        </p>
      )}
    </article>
  );
}
