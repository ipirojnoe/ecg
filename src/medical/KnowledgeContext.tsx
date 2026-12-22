import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadKnowledgeBundle, type LoadedData } from './loadData';
import { useAsync } from '../hooks/useAsync';

interface Knowledge {
  data: LoadedData | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

const KnowledgeContext = createContext<(Knowledge & { request: () => void }) | null>(null);

/**
 * The medical texts weigh almost 2 MB, so they are downloaded when the first component asks for them:
 * a case opens without them and needs the sources only in the review.
 */
export function KnowledgeProvider({ children }: { children: ReactNode }) {
  const [requested, setRequested] = useState(false);
  const state = useAsync<LoadedData | null>(
    () => (requested ? loadKnowledgeBundle() : Promise.resolve(null)),
    [requested],
  );
  const { data, error, reload } = state;
  const loading = state.loading || !requested;
  const value = useMemo(
    () => ({ data, loading, error, reload, request: () => setRequested(true) }),
    [data, loading, error, reload],
  );
  return <KnowledgeContext.Provider value={value}>{children}</KnowledgeContext.Provider>;
}

export function useKnowledge(): Knowledge {
  const ctx = useContext(KnowledgeContext);
  if (!ctx) throw new Error('useKnowledge must be used within KnowledgeProvider');
  const { request } = ctx;
  useEffect(request, [request]);
  return ctx;
}

export type { LoadedData };
