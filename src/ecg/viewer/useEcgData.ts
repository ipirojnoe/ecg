import { useEffect, useMemo, useState } from 'react';
import { useAnnotationsAttempt } from '../../hooks/useAnnotationsAttempt';
import { fetchSignalBuffer, loadAnnotations } from '../../medical/loadData';
import type { AnnotationDoc, EcgRecord } from '../../medical/schemas';
import { decodeSignal, medianByLead, type DecodedSignal } from '../signal';

/** Signal of the record (downloaded only when a viewer is mounted) and its manual annotations (only when shown). */
export function useEcgData(record: EcgRecord, wantAnnotations: boolean) {
  const [signal, setSignal] = useState<DecodedSignal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [annotations, setAnnotations] = useState<AnnotationDoc | null>(null);
  const [annotationsAttempt, retryAnnotations] = useAnnotationsAttempt(record.ecg_id);
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);
  const annotationsError = failedAttempt === annotationsAttempt;

  useEffect(() => {
    let cancelled = false;
    fetchSignalBuffer(record)
      .then((buffer) => decodeSignal(buffer, record))
      .then((decoded) => {
        if (!cancelled) setSignal(decoded);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [record, attempt]);

  const requestAnnotations = wantAnnotations && signal !== null && annotations === null;
  useEffect(() => {
    if (!requestAnnotations) return;
    let cancelled = false;
    loadAnnotations(record.ecg_id)
      .then((doc) => {
        if (!cancelled) setAnnotations(doc);
      })
      .catch(() => {
        if (!cancelled) setFailedAttempt(annotationsAttempt);
      });
    return () => {
      cancelled = true;
    };
  }, [requestAnnotations, record.ecg_id, annotationsAttempt]);

  // Some records (QTDB) have a large constant offset: the trace is centred on its median. Voltages stay exact.
  const displayOffsets = useMemo(() => (signal ? medianByLead(signal) : undefined), [signal]);

  return {
    signal,
    loading: signal === null && error === null,
    error,
    retry() {
      setError(null);
      setAttempt((n) => n + 1);
    },
    displayOffsets,
    annotations,
    annotationsLoading: requestAnnotations && !annotationsError,
    annotationsError,
    retryAnnotations,
  };
}
