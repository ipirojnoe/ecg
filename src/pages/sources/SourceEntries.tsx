import type { ReactNode } from 'react';
import { Citation } from '../../components/ui/Citation';
import { Disclosure } from '../../components/ui/Disclosure';
import { sourceTitle, sourceTypeLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import type { Claim, Source } from '../../medical/schemas';
import { tid } from '../../testing/testIds';
import { authorsText } from './authors';

const t = ru.sources;

/** Identifiers and checksums: needed to check the origin, not to study. */
function TechnicalData({ children }: { children: ReactNode }) {
  return (
    <Disclosure summary={t.technical} data-provenance="true">
      <div className="small muted break-anywhere">{children}</div>
    </Disclosure>
  );
}

export function SourceEntry({ source, claims }: { source: Source; claims: Claim[] }) {
  const authors = authorsText(source);
  const published = source.year ?? source.date_published;
  const facts = [authors, published, t.accessed(source.access_date)].filter(Boolean).join(', ');
  return (
    <article data-testid={tid('source-{sourceId}', { sourceId: source.id })}>
      <div className="stack-sm">
        <div className="row-between small muted">
          <span>{sourceTypeLabel(source.type)}</span>
          <span>{t.claims(claims.length)}</span>
        </div>
        <h3>{`${sourceTitle(source.title)} `}</h3>
        <p className="small muted">{facts}</p>
        <div className="row small">
          <a href={source.url} target="_blank" rel="noreferrer noopener">
            {t.openSource}
          </a>
          {source.doi && (
            <a href={`https://doi.org/${source.doi}`} target="_blank" rel="noreferrer noopener">
              DOI {source.doi}
            </a>
          )}
          {source.pmid && <span>PMID {source.pmid}</span>}
        </div>
        <p className="small muted">{t.license(source.license)}</p>
        {claims.length > 0 && (
          <Disclosure lazy summary={t.showClaims(claims.length)}>
            <div className="stack">
              {claims.map((claim) => (
                <Citation
                  key={claim.claim_id}
                  claim={claim}
                  testId={tid('claim-{claimId}', { claimId: claim.claim_id })}
                />
              ))}
            </div>
          </Disclosure>
        )}
        <TechnicalData>
          <p>{source.id}</p>
          <p>{source.url}</p>
          <p>{t.checksum(source.content_sha256)}</p>
        </TechnicalData>
      </div>
    </article>
  );
}

export function ClaimEntry({ claim, source }: { claim: Claim; source: Source | undefined }) {
  return (
    <div data-testid={tid('claim-row-{claimId}', { claimId: claim.claim_id })}>
      <div className="stack-sm">
        <Citation claim={claim} title={sourceTitle(source?.title ?? claim.document_title ?? '')} />
        <TechnicalData>
          <p>{`${claim.claim_id}, ${claim.source_id}`}</p>
          <p>{t.checksum(claim.local_source_checksum_sha256)}</p>
        </TechnicalData>
      </div>
    </div>
  );
}
