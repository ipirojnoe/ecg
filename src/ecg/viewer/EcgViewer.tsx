import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ru } from '../../copy/ru';
import { PHONE_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import type { EcgRecord } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';
import { useTheme } from '../../state/ThemeController';
import { tid } from '../../testing/testIds';
import type { EcgEvidence } from '../evidence';
import { channelOptionValue, displayLeadLabels, resolveRecordLead } from '../layout';
import type { MeasurementResult } from '../measurements';
import { getEcgTheme } from '../theme';
import { EcgCanvasSurface, type DrawnFrame } from './EcgCanvasSurface';
import { EcgToolbar } from './EcgToolbar';
import { viewGeometry } from './geometry';
import { KeyboardHelp } from './KeyboardHelp';
import { MarkerList } from './MarkerList';
import { SignalError } from './SignalError';
import { useTestApi } from './testApi';
import { useCaliper } from './useCaliper';
import { useEcgData } from './useEcgData';
import { useEvidence } from './useEvidence';
import { useFullscreen } from './useFullscreen';
import { useKeyboardCaliper } from './useKeyboardCaliper';
import { usePointerGestures } from './usePointerGestures';
import { useSurfaceSize } from './useSurfaceSize';
import { useViewerState, type SharedScale } from './useViewerState';
import { ViewerSpeech } from './ViewerSpeech';
import { ViewerStatus } from './ViewerStatus';
import styles from './Viewer.module.css';

const t = ru.ecg;

export interface EcgViewerProps {
  /** Record to show. Its signal is downloaded when the viewer appears. */
  record: EcgRecord;
  /** Reference beat of the case: a long record opens with this moment in the middle of the window. */
  focus?: { time_ms: number; lead: string } | null;
  /** Lead to measure in. It is framed on the ECG; the layout does not change. */
  recommendedLead?: string | null;
  /** Without measuring tools and markers: the comparison view. */
  compact?: boolean;
  /** Common speed and gain of several viewers. Without it they come from the settings. */
  scale?: SharedScale | null;
  /** Test id of the canvas and name of the viewer in the test API. Must be unique on the page. */
  testId?: string;
  /** Shows the manual annotations after the answer is submitted. */
  revealAnswers?: boolean;
  /** Interval to frame on the ECG. A new object brings it on the screen again. */
  evidence?: EcgEvidence | null;
  /** The measurement on the ECG now: to take it into an answer. */
  onMeasure?: (result: MeasurementResult | null) => void;
}

/**
 * ECG viewer: a real record on ECG paper with view controls, calipers and markers.
 *
 * - Opens with all leads; the speed and gain come from the settings. A sheet that is wider than its place takes the
 *   width of the place; a calibrated one keeps its physical size and scrolls inside its frame, except on a phone.
 * - Measures in milliseconds and millivolts of the record, so zoom, pan and the size of the canvas do not matter.
 * - Works with a mouse, a finger and a keyboard (the list of keys opens with «?»); another record starts afresh.
 */
export function EcgViewer(props: EcgViewerProps) {
  return <Viewer key={props.record.ecg_id} {...props} />;
}

function Viewer({
  record,
  focus = null,
  recommendedLead = null,
  compact = false,
  scale = null,
  testId = 'ecg-canvas',
  revealAnswers = false,
  evidence = null,
  onMeasure,
}: EcgViewerProps) {
  const { settings } = useProgress().progress;
  const themeName = useTheme();
  const descriptionId = useId();
  const [wrapper, setWrapper] = useState<HTMLElement | null>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [state, dispatch] = useViewerState(
    () => ({
      durationMs: record.duration_seconds * 1000,
      speed: scale?.speed ?? settings.defaultSpeed,
      gain: scale?.gain ?? settings.defaultGain,
      focusMs: focus?.time_ms ?? null,
    }),
    scale,
    revealAnswers,
  );
  const showAnnotations = state.annotations;
  const data = useEcgData(record, showAnnotations);
  const { signal } = data;
  const fullscreen = useFullscreen(wrapper);
  const { width: containerWidth, dpr } = useSurfaceSize(scroller);

  const calibrationPxPerMm = settings.screenCalibrationPxPerMm ?? null;
  const phone = useMediaQuery(PHONE_QUERY);
  const { layout, cssScale, gridPxPerMm, fitWidth, physicalMm } = useMemo(
    () =>
      viewGeometry({
        state,
        recordLeads: record.leads,
        displayOffsetsByIndex: data.displayOffsets,
        containerWidth,
        calibrationPxPerMm,
        phone,
      }),
    [state, record.leads, data.displayOffsets, containerWidth, calibrationPxPerMm, phone],
  );

  const leadLabels = useMemo(() => displayLeadLabels(record.leads), [record.leads]);
  const highlightLead = recommendedLead && resolveRecordLead(record.leads, recommendedLead);
  const singleLead = highlightLead || resolveRecordLead(record.leads, 'II') || record.leads[0];

  const { annotations } = data;
  const input = useMemo(
    () =>
      signal && {
        layout,
        gridPxPerMm,
        speedMmPerSec: state.speed,
        gainMmPerMv: state.gain,
        zoom: state.zoom,
        record,
        signal,
        annotations,
        showAnnotations,
        markers: state.markers,
        caliper: state.caliper,
        cursor: state.cursor,
        highlightLead,
        theme: getEcgTheme(themeName),
      },
    [signal, layout, gridPxPerMm, state, record, annotations, showAnnotations, highlightLead, themeName],
  );

  const { caliper } = state;
  const points = useCaliper(layout, caliper, dispatch);
  const gestures = usePointerGestures({ layout, cssScale, state, caliper: points, scroller, dispatch });
  const keyboard = useKeyboardCaliper({
    layout,
    cssScale,
    state,
    signal,
    recommendedLead: highlightLead,
    scroller,
    dispatch,
  });

  const highlights = useEvidence({
    evidence,
    layout,
    cssScale,
    recordLeads: record.leads,
    wrapper,
    scroller,
    dispatch,
  });
  const measurement = caliper?.result ?? null;
  useEffect(() => onMeasure?.(measurement), [onMeasure, measurement]);

  const drawn = useRef<DrawnFrame | null>(null);
  const onDraw = useCallback((frame: DrawnFrame) => {
    drawn.current = frame;
  }, []);
  useTestApi(testId, {
    getState: () => ({
      layout,
      signalLoaded: signal !== null,
      loading: data.loading,
      error: data.error,
      summary: drawn.current?.summary ?? null,
      canvasWidth: drawn.current?.canvasWidth ?? 0,
      canvasHeight: drawn.current?.canvasHeight ?? 0,
      markers: state.markers,
      caliper,
      cursor: state.cursor,
      speedMmPerSec: state.speed,
      gainMmPerMv: state.gain,
      zoom: state.zoom,
      fitWidth,
      gridPxPerMm,
      selectedLead: state.lead,
      showAnnotations,
      annotationsAvailable: Boolean(annotations?.available),
      themeName,
      dpr,
      calibrationPxPerMm,
      viewStartMs: layout.viewStartMs,
      viewDurationMs: layout.viewDurationMs,
    }),
    getMeasurement: () => measurement,
  });

  const maxStartMs = state.durationMs - layout.viewDurationMs;
  const canPan = maxStartMs > 1;

  return (
    <div
      ref={setWrapper}
      className={styles.viewer}
      data-testid={tid('{viewerId}-wrapper', { viewerId: testId })}
      data-loaded={signal !== null}
      data-mode={layout.mode}
      data-lead={state.lead}
      data-ecg-id={record.ecg_id}
    >
      {data.loading && (
        <p className="muted" role="status" data-testid={tid('ecg-loading')}>
          {t.loadingSignal}
        </p>
      )}
      {data.error ? (
        <SignalError onRetry={data.retry} />
      ) : (
        <>
          <EcgToolbar
            state={state}
            dispatch={dispatch}
            leads={record.leads.map((_, i) => ({
              value: channelOptionValue(record.leads, i),
              label: leadLabels[i],
            }))}
            singleLead={channelOptionValue(record.leads, record.leads.indexOf(singleLead))}
            compact={compact}
            fitWidth={fitWidth}
            canPan={canPan}
            annotations={showAnnotations}
            fullscreen={fullscreen}
          />
          {state.help && <KeyboardHelp onClose={() => dispatch({ type: 'help', open: false })} />}
          {canPan && (
            <label className={styles.scrubber}>
              {t.position(layout.viewStartMs)}
              <input
                type="range"
                data-testid={tid('time-scrubber')}
                min={0}
                max={maxStartMs}
                step={Math.max(1, layout.viewDurationMs / 10)}
                value={layout.viewStartMs}
                onChange={(e) => dispatch({ type: 'panTo', startMs: Number(e.target.value) })}
                aria-label={t.positionLabel}
              />
            </label>
          )}
          <EcgCanvasSurface
            viewerId={testId}
            width={layout.width * cssScale}
            height={layout.height * cssScale}
            cssScale={cssScale}
            dpr={dpr}
            input={input}
            handles={points.handles}
            loupe={gestures.loupe}
            highlights={highlights}
            scrollRef={setScroller}
            onDraw={onDraw}
            aria-label={t.canvas(record.n_leads, record.duration_seconds)}
            aria-describedby={descriptionId}
            {...gestures.handlers}
            {...keyboard}
          />
          <ViewerSpeech
            descriptionId={descriptionId}
            state={state}
            layout={layout}
            leadLabels={leadLabels}
            measurement={measurement}
          />
          {measurement && (
            <p className={styles.measurement} data-testid={tid('measurement-result')}>
              {measurement.text}
            </p>
          )}
          <ViewerStatus
            state={state}
            layout={layout}
            data={data}
            showAnnotations={showAnnotations}
            recommended={highlightLead && leadLabels[record.leads.indexOf(highlightLead)]}
            physicalMm={physicalMm}
            calibrated={calibrationPxPerMm !== null}
          />
          {!compact && (
            <MarkerList
              markers={state.markers}
              leadLabels={leadLabels}
              onDelete={(id) => dispatch({ type: 'deleteMarker', id })}
              onClear={() => dispatch({ type: 'clearMarkers' })}
            />
          )}
        </>
      )}
    </div>
  );
}
