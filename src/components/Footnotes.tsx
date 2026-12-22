import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react';
import { sourceTitle } from '../copy/labels';
import { ru } from '../copy/ru';
import { useKnowledge } from '../medical/KnowledgeContext';
import type { Claim, Source } from '../medical/schemas';
import { tid } from '../testing/testIds';
import { Citation } from './ui/Citation';
import { Disclosure } from './ui/Disclosure';
import styles from './Footnotes.module.css';

const t = ru.citation;

interface Entry {
  source: Source;
  claims: Claim[];
}

interface FootnotesValue {
  entries: Entry[];
  numberOf: Map<string, number>;
  items: React.RefObject<Map<number, HTMLLIElement>>;
}

const FootnotesContext = createContext<FootnotesValue>({
  entries: [],
  numberOf: new Map(),
  items: { current: new Map() },
});

/**
 * One list of sources for a whole text. A source gets its number when it is mentioned for the first time, so
 * `claimIds` go in the order of reading; several statements of one source share the number.
 */
export function Footnotes({ claimIds, children }: { claimIds: string[]; children: ReactNode }) {
  const { data } = useKnowledge();
  const items = useRef(new Map<number, HTMLLIElement>());
  const key = claimIds.join(' ');
  const value = useMemo(() => {
    const entries: Entry[] = [];
    const numberOf = new Map<string, number>();
    for (const id of new Set(key.split(' '))) {
      const claim = data?.claims.find((c) => c.claim_id === id);
      const source = claim && data?.sources.find((s) => s.id === claim.source_id);
      if (!source) continue;
      let index = entries.findIndex((entry) => entry.source.id === source.id);
      if (index < 0) index = entries.push({ source, claims: [] }) - 1;
      entries[index].claims.push(claim);
      numberOf.set(id, index + 1);
    }
    return { entries, numberOf, items };
  }, [data, key]);
  return <FootnotesContext.Provider value={value}>{children}</FootnotesContext.Provider>;
}

/** More marks than this are folded into one button: a row of numbers says nothing to the reader. */
const MAX_REFS = 5;

/** «[1] [3]»: buttons that lead to the entries of the list. */
export function FootnoteRefs({ claimIds }: { claimIds: string[] }) {
  const { numberOf, items } = useContext(FootnotesContext);
  const numbers = [...new Set(claimIds.flatMap((id) => numberOf.get(id) ?? []))].sort((a, b) => a - b);
  const open = (n: number) => {
    const item = items.current.get(n);
    item?.scrollIntoView?.({ block: 'center' });
    item?.focus({ preventScroll: true });
  };
  if (numbers.length > MAX_REFS)
    return (
      <button type="button" className={styles.ref} onClick={() => open(numbers[0])}>
        [{t.manySources(numbers.length)}]
      </button>
    );
  return numbers.map((n) => (
    <button
      key={n}
      type="button"
      className={styles.ref}
      aria-label={t.footnote(n)}
      onClick={() => open(n)}
      data-testid={tid('footnote-{number}', { number: n })}
    >
      [{n}]
    </button>
  ));
}

/** The numbered sources with the exact quotes behind the text. */
export function FootnoteList({ title }: { title?: ReactNode }) {
  const { entries, items } = useContext(FootnotesContext);
  if (entries.length === 0) return null;
  return (
    <section className="stack-sm" data-testid={tid('claim-citations')}>
      {title}
      <ol className={styles.list}>
        {entries.map(({ source, claims }, i) => (
          <li
            key={source.id}
            ref={(el) => {
              if (el) items.current.set(i + 1, el);
              else items.current.delete(i + 1);
            }}
            tabIndex={-1}
            data-testid={tid('source-{sourceId}', { sourceId: source.id })}
          >
            <a href={source.url} target="_blank" rel="noreferrer noopener">
              {sourceTitle(source.title)}
            </a>
            <Disclosure lazy className="small" summary={t.quotes(claims.length)}>
              {claims.map((claim) => (
                <Citation
                  key={claim.claim_id}
                  claim={claim}
                  testId={tid('claim-{claimId}', { claimId: claim.claim_id })}
                />
              ))}
            </Disclosure>
          </li>
        ))}
      </ol>
    </section>
  );
}
