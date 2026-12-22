import { buildHash } from '../../app/routes';
import { Button } from '../../components/ui/Button';
import { ru } from '../../copy/ru';
import { tid } from '../../testing/testIds';
import type { EcgLayout } from '../layout';
import type { useEcgData } from './useEcgData';
import type { ViewerState } from './useViewerState';
import styles from './Viewer.module.css';

const t = ru.ecg;

interface ViewerStatusProps {
  state: ViewerState;
  layout: EcgLayout;
  data: ReturnType<typeof useEcgData>;
  showAnnotations: boolean;
  /** Label of the lead recommended for the task. */
  recommended: string | null;
  physicalMm: boolean;
  calibrated: boolean;
}

/** Lines under the canvas: hints, problems with the annotations, scale of the record. */
export function ViewerStatus(props: ViewerStatusProps) {
  const { state, layout, data, recommended, physicalMm, calibrated } = props;
  const { tool, caliper, speed, gain, zoom } = state;
  return (
    <div className={styles.status}>
      {recommended && <p data-testid={tid('ecg-recommended-lead')}>{t.recommendedLead(recommended)}</p>}
      {tool !== 'pan' && tool !== 'marker' && <p data-testid={tid('caliper-hint')}>{t.caliperHint}</p>}
      {caliper?.points.length === 1 && <p>{t.secondPoint}</p>}
      {data.annotationsLoading && <p>{t.loadingAnnotations}</p>}
      {props.showAnnotations && data.annotations?.available === false && <p>{t.annotationsNone}</p>}
      {data.annotationsError && (
        <p className="row" role="alert" data-testid={tid('annotations-error')}>
          {t.annotationsError}
          <Button onClick={data.retryAnnotations} data-testid={tid('annotations-retry')}>
            {ru.common.retry}
          </Button>
        </p>
      )}
      <p data-testid={tid('view-status')}>
        {t.status({
          mode: layout.mode,
          // One channel on the sheet: its name says more than «Все отведения».
          lead: layout.cells.length === 1 ? layout.cells[0].displayLabel : null,
          speed,
          gain,
          zoom,
          startMs: layout.viewStartMs,
          endMs: layout.viewEndMs,
        })}
      </p>
      <div className={styles.scale}>
        <p data-testid={tid('ecg-scale-legend')}>
          {t.legend(speed, gain)} {physicalMm ? t.calibrated : calibrated ? t.notPhysical : t.notCalibrated}
        </p>
        {!calibrated && (
          <a className={styles.calibrate} href={buildHash('calibration')}>
            {t.calibrate}
          </a>
        )}
      </div>
    </div>
  );
}
