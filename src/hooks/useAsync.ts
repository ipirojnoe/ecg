import { useCallback, useEffect, useRef, useState } from 'react';

interface AsyncState<T> {
  key: string;
  data: T | null;
  loading: boolean;
  error: string | null;
}

export function useAsync<T>(
  loader: () => Promise<T>,
  deps: unknown[],
): { data: T | null; loading: boolean; error: string | null; reload: () => void } {
  const [nonce, setNonce] = useState(0);
  const depsKey = JSON.stringify(deps);
  const requestKey = `${depsKey}|${nonce}`;
  const [state, setState] = useState<AsyncState<T>>({
    key: requestKey,
    data: null,
    loading: true,
    error: null,
  });
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  useEffect(() => {
    let cancelled = false;
    setState({ key: requestKey, data: null, loading: true, error: null });
    loaderRef
      .current()
      .then((value) => {
        if (!cancelled) setState({ key: requestKey, data: value, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({
            key: requestKey,
            data: null,
            loading: false,
            error: err instanceof Error ? err.message : 'Ошибка загрузки данных',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [requestKey]);
  // Synchronously expose loading/empty data when dependencies changed before the effect runs.
  const current: AsyncState<T> =
    state.key === requestKey ? state : { key: requestKey, data: null, loading: true, error: null };
  return { data: current.data, loading: current.loading, error: current.error, reload };
}
