// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { FootnoteList, FootnoteRefs, Footnotes } from '../../src/components/Footnotes';
import { loadKnowledgeBundle } from '../../src/medical/loadData';
import { KnowledgeProvider } from '../../src/medical/KnowledgeContext';
import { installBrowser } from './browser';

beforeAll(installBrowser);
afterEach(cleanup);

describe('Footnotes', () => {
  it('numbers the sources in the order of reading; a mark leads to its source with the exact quotes', async () => {
    const { claims } = await loadKnowledgeBundle();
    const [first] = claims;
    const sameSource = claims.find((c) => c !== first && c.source_id === first.source_id)!;
    const other = claims.find((c) => c.source_id !== first.source_id)!;
    const ids = [first, sameSource, other].map((c) => c.claim_id);
    render(
      <KnowledgeProvider>
        <Footnotes claimIds={[...ids, 'CLM-UNKNOWN']}>
          <p data-testid="text">
            <FootnoteRefs claimIds={[other.claim_id, sameSource.claim_id, first.claim_id, 'CLM-UNKNOWN']} />
          </p>
          <FootnoteList />
        </Footnotes>
      </KnowledgeProvider>,
    );
    const list = await screen.findByTestId('claim-citations');
    expect(screen.getByTestId('text').textContent).toBe('[1][2]');
    expect(within(list).getAllByRole('link')).toHaveLength(2);

    fireEvent.click(screen.getByTestId('footnote-2'));
    const item = screen.getByTestId(`source-${other.source_id}`);
    expect(document.activeElement).toBe(item);
    // The quotes are drawn when they are opened.
    expect(screen.queryByTestId(`claim-${first.claim_id}`)).toBeNull();
    const source = screen.getByTestId(`source-${first.source_id}`);
    const details = source.querySelector('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    expect(within(source).getAllByTestId(/^claim-/)).toHaveLength(2);
  });
});
