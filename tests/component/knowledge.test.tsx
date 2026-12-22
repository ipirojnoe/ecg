// @vitest-environment jsdom
// Plan task T8.3: the medical texts are downloaded only when something on the page shows them.
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeProvider, useKnowledge } from '../../src/medical/KnowledgeContext';
import { loadKnowledgeBundle } from '../../src/medical/loadData';

vi.mock('../../src/medical/loadData', () => ({
  loadKnowledgeBundle: vi.fn(() => Promise.resolve({ claims: [], sources: [] })),
}));

function Reader() {
  const { data, loading } = useKnowledge();
  return <p>{loading ? 'loading' : data ? 'ready' : 'empty'}</p>;
}

describe('KnowledgeProvider', () => {
  beforeEach(() => vi.mocked(loadKnowledgeBundle).mockClear());

  it('downloads nothing until a component asks for the texts, then once', async () => {
    const page = render(<KnowledgeProvider>case</KnowledgeProvider>);
    await waitFor(() => expect(screen.getByText('case')).toBeTruthy());
    expect(loadKnowledgeBundle).not.toHaveBeenCalled();
    page.rerender(
      <KnowledgeProvider>
        <Reader />
        <Reader />
      </KnowledgeProvider>,
    );
    expect(screen.queryByText('empty')).toBeNull();
    await waitFor(() => expect(screen.getAllByText('ready')).toHaveLength(2));
    expect(loadKnowledgeBundle).toHaveBeenCalledTimes(1);
  });
});
