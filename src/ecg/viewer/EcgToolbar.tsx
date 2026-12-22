import type { Dispatch, ReactNode } from 'react';
import { Icon } from '../../components/ui/Icon';
import { formatMmPerMv, formatMmPerSec } from '../../copy/format';
import { ru } from '../../copy/ru';
import { tid } from '../../testing/testIds';
import type { MeasurementTool } from '../measurements';
import { GAINS_MM_PER_MV, SPEEDS_MM_PER_SEC } from '../transform';
import { windowMs, type ViewerAction, type ViewerState } from './useViewerState';
import styles from './Viewer.module.css';

const t = ru.ecg;
const TOOLS = Object.keys(t.toolNames) as MeasurementTool[];
/** A pan button moves the window by a quarter. */
const PAN_SHARE = 0.25;

interface EcgToolbarProps {
  state: ViewerState;
  dispatch: Dispatch<ViewerAction>;
  leads: { value: string; label: string }[];
  /** Lead opened by the «one lead» layout. */
  singleLead: string;
  /** Without measuring tools: the comparison view. */
  compact: boolean;
  /** The sheet takes the width of the screen. */
  fitWidth: boolean;
  canPan: boolean;
  annotations: boolean;
  fullscreen: { active: boolean; toggle: (() => void) | null };
}

function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <div className={styles.section} role="group" aria-label={title} data-testid={testId}>
      <span className={styles.sectionTitle} aria-hidden="true">
        {title}
      </span>
      <div className={styles.controls}>{children}</div>
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.group} role="group" aria-label={label}>
      {children}
    </div>
  );
}

function ViewControls(props: EcgToolbarProps) {
  const { state, dispatch, leads, singleLead, fitWidth, canPan, fullscreen } = props;
  const pan = (direction: 1 | -1) =>
    dispatch({ type: 'panBy', deltaMs: direction * PAN_SHARE * windowMs(state) });
  const setLead = (lead: string) => dispatch({ type: 'lead', lead });
  return (
    <>
      {/* One lead has nothing to choose; without 12 leads the list of leads says the same as the layout. */}
      {leads.length > 1 && (
        <Group label={t.layout}>
          {leads.length === 12 && (
            <select
              aria-label={t.layout}
              value={state.lead === 'all' ? 'all' : 'single'}
              onChange={(e) => setLead(e.target.value === 'all' ? 'all' : singleLead)}
              data-testid={tid('ecg-layout-select')}
            >
              <option value="all">{t.layout12}</option>
              <option value="single">{t.layoutSingle}</option>
            </select>
          )}
          <select
            aria-label={t.lead}
            value={state.lead}
            onChange={(e) => setLead(e.target.value)}
            data-testid={tid('lead-select')}
          >
            <option value="all">{t.allLeads}</option>{' '}
            {leads.map((lead) => (
              <option key={lead.value} value={lead.value}>
                {lead.label}
              </option>
            ))}
          </select>
        </Group>
      )}
      <Group label={t.speed}>
        {SPEEDS_MM_PER_SEC.map((speed) => (
          <button
            key={speed}
            type="button"
            aria-pressed={state.speed === speed}
            onClick={() => dispatch({ type: 'speed', speed })}
            data-testid={tid(`speed-${speed}`)}
          >
            {formatMmPerSec(speed)}
          </button>
        ))}
      </Group>
      <Group label={t.gain}>
        {GAINS_MM_PER_MV.map((gain) => (
          <button
            key={gain}
            type="button"
            aria-pressed={state.gain === gain}
            onClick={() => dispatch({ type: 'gain', gain })}
            data-testid={tid(`gain-${gain}`)}
          >
            {formatMmPerMv(gain)}
          </button>
        ))}
      </Group>
      <Group label={t.zoom}>
        <button
          type="button"
          onClick={() => dispatch({ type: 'zoomStep', direction: -1 })}
          aria-label={t.zoomOut}
          data-testid={tid('zoom-out')}
        >
          <Icon name="minus" size={16} />
        </button>
        <button
          type="button"
          onClick={() => dispatch({ type: 'zoomStep', direction: 1 })}
          aria-label={t.zoomIn}
          data-testid={tid('zoom-in')}
        >
          <Icon name="plus" size={16} />
        </button>
        <button type="button" onClick={() => dispatch({ type: 'wholeRecord' })} data-testid={tid('zoom-fit')}>
          {t.zoomFit}
        </button>
        <button
          type="button"
          aria-pressed={fitWidth}
          onClick={() => dispatch({ type: 'fitWidth', on: !fitWidth })}
          data-testid={tid('ecg-fit-mode')}
        >
          {t.fitWidth}
        </button>
      </Group>
      <Group label={t.pan}>
        <button
          type="button"
          onClick={() => pan(-1)}
          disabled={!canPan}
          aria-label={t.panLeft}
          data-testid={tid('pan-left')}
        >
          <Icon name="back" size={16} />
        </button>
        <button
          type="button"
          onClick={() => pan(1)}
          disabled={!canPan}
          aria-label={t.panRight}
          data-testid={tid('pan-right')}
        >
          <Icon name="forward" size={16} />
        </button>
      </Group>
      {fullscreen.toggle && (
        <button type="button" onClick={fullscreen.toggle} data-testid={tid('ecg-fullscreen')}>
          {fullscreen.active ? t.exitFullscreen : t.fullscreen}
        </button>
      )}
    </>
  );
}

/** Three groups: how the record is shown, what is measured, everything else. */
export function EcgToolbar(props: EcgToolbarProps) {
  const { state, dispatch, compact } = props;
  return (
    <div className={styles.toolbar} role="toolbar" aria-label={t.toolbar} data-testid={tid('ecg-toolbar')}>
      <Section title={t.viewGroup}>
        <ViewControls {...props} />
      </Section>
      {!compact && (
        <Section title={t.tools}>
          <Group label={t.tools}>
            {TOOLS.map((tool) => (
              <button
                key={tool}
                type="button"
                aria-pressed={state.tool === tool}
                onClick={() => dispatch({ type: 'tool', tool })}
                data-testid={tid('tool-{tool}', { tool })}
              >
                {`${t.toolNames[tool]} `}
              </button>
            ))}
          </Group>
          <button
            type="button"
            onClick={() => dispatch({ type: 'clearCaliper' })}
            disabled={state.caliper === null}
            data-testid={tid('clear-caliper')}
          >
            {t.clearCaliper}
          </button>
        </Section>
      )}
      <Section title={t.moreGroup} testId={tid('ecg-more-tools')}>
        <button
          type="button"
          aria-pressed={props.annotations}
          onClick={() => dispatch({ type: 'annotations' })}
          data-testid={tid('annotations-toggle')}
        >
          {t.annotations}
        </button>
        <button
          type="button"
          aria-expanded={state.help}
          onClick={() => dispatch({ type: 'help' })}
          data-testid={tid('ecg-help-toggle')}
        >
          {t.help}
        </button>
      </Section>
    </div>
  );
}
