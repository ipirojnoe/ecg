import { useRef, useState } from 'react';
import { buildHash } from '../../app/routes';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { NumberField } from '../../components/ui/NumberField';
import { PageHeader } from '../../components/ui/PageHeader';
import { ru } from '../../copy/ru';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import { CalibrationRuler, CARD_MM, CardOutline, GridSample } from './CalibrationRuler';

const t = ru.calibration;

const RULER_MM = 100;
/** 100 mm at the uncalibrated scale of the viewer: 4 CSS pixels per millimetre. */
const RULER_PX = 400;
const MIN_MM = 20;
const MAX_MM = 200;
const MIN_PX_PER_MM = 1;
const MAX_PX_PER_MM = 20;
/** Screens in use: from a large monitor to a dense phone. */
const CARD_PX = { min: 170, max: 860 };
const GRID_MM = 50;

export default function CalibrationPage() {
  const { progress, actions } = useProgress();
  const [measured, setMeasured] = useState('100');
  const [cardPx, setCardPx] = useState(() =>
    Math.round(CARD_MM * (progress.settings.screenCalibrationPxPerMm ?? RULER_PX / RULER_MM)),
  );
  const [message, setMessage] = useState<string | null>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const pxPerMm = progress.settings.screenCalibrationPxPerMm ?? null;

  const save = (factor: number) => {
    const value = Math.round(factor * 1000) / 1000;
    if (value < MIN_PX_PER_MM || value > MAX_PX_PER_MM) return setMessage(t.badFactor);
    actions.setSettings({ screenCalibrationPxPerMm: value });
    setMessage(t.saved(value));
  };
  const apply = () => {
    const mm = Number(measured.replace(',', '.'));
    if (!(mm >= MIN_MM && mm <= MAX_MM)) return setMessage(t.badLength(MIN_MM, MAX_MM));
    const width = ruler.current?.getBoundingClientRect().width || RULER_PX;
    save(width / mm);
  };
  const reset = () => {
    actions.setSettings({ screenCalibrationPxPerMm: null });
    setMessage(t.cleared);
  };

  return (
    <div className="stack-lg" data-testid={tid('screen-calibration-wizard')}>
      <PageHeader title={t.title} lead={t.lead} back={{ href: buildHash('settings'), label: t.back }} />
      <Card title={t.card}>
        <p className="prose">{t.cardText}</p>
        <CardOutline pxPerMm={cardPx / CARD_MM} label={t.cardShape} testId={tid('calibration-card')} />
        <label className="stack-sm narrow">
          <span>{t.cardSlider}</span>
          <input
            type="range"
            min={CARD_PX.min}
            max={CARD_PX.max}
            value={cardPx}
            onChange={(e) => setCardPx(Number(e.target.value))}
            data-testid={tid('calibration-card-size')}
          />
        </label>
        <div>
          <Button
            variant="primary"
            onClick={() => save(cardPx / CARD_MM)}
            data-testid={tid('apply-card-calibration')}
          >
            {t.applyCard}
          </Button>
        </div>
      </Card>
      <Card title={t.measure}>
        <div className="stack">
          <ol className="prose">
            {t.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <CalibrationRuler ref={ruler} width={RULER_PX} label={t.ruler} testId={tid('calibration-ruler')} />
          <form
            className="row"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              apply();
            }}
          >
            <NumberField
              label={t.measured}
              unit={t.unit}
              min={MIN_MM}
              max={MAX_MM}
              step="0.5"
              value={measured}
              onValueChange={setMeasured}
              data-testid={tid('calibration-measured-mm')}
            />
            <Button type="submit" variant="primary" data-testid={tid('apply-calibration')}>
              {t.apply}
            </Button>
          </form>
        </div>
      </Card>
      <Card title={t.check}>
        <div className="stack">
          <p data-testid={tid('calibration-status')}>{t.status(pxPerMm)}</p>
          {message && (
            <p role="status" data-testid={tid('calibration-message')}>
              {message}
            </p>
          )}
          {pxPerMm !== null && (
            <>
              <p>{t.checkText}</p>
              <CalibrationRuler
                width={RULER_MM * pxPerMm}
                label={t.calibratedRuler}
                testId={tid('calibration-ruler-calibrated')}
              />
              <p>{t.gridText}</p>
              <GridSample
                pxPerMm={pxPerMm}
                widthMm={GRID_MM}
                label={t.grid(GRID_MM)}
                testId={tid('calibration-grid')}
              />
              <div>
                <Button onClick={reset} data-testid={tid('reset-calibration')}>
                  {t.reset}
                </Button>
              </div>
            </>
          )}
          <p className="small muted">{t.afterZoom}</p>
        </div>
      </Card>
    </div>
  );
}
