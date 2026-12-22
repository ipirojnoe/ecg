import { useEffect, useRef } from 'react';
import type { MeasurementResult } from '../measurements';

interface ViewerTestApi {
  getState: () => object;
  getMeasurement: () => MeasurementResult | null;
}

/**
 * Gives browser tests the state of the viewer as `window.__ECG_TEST_APIS__[viewerId]`.
 * Exists only in builds with VITE_E2E=1 (D-22): elsewhere the bundler removes the body (CHK-UI-07).
 */
export function useTestApi(viewerId: string, api: ViewerTestApi): void {
  const latest = useRef(api);
  useEffect(() => {
    latest.current = api;
  });
  useEffect(() => {
    if (import.meta.env.VITE_E2E !== '1') return;
    const host = window as unknown as { __ECG_TEST_APIS__?: Record<string, ViewerTestApi> };
    const apis = (host.__ECG_TEST_APIS__ ??= {});
    const entry: ViewerTestApi = {
      getState: () => latest.current.getState(),
      getMeasurement: () => latest.current.getMeasurement(),
    };
    apis[viewerId] = entry;
    return () => {
      if (apis[viewerId] === entry) delete apis[viewerId];
    };
  }, [viewerId]);
}
