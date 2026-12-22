import { buildHash } from '../../app/routes';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Checkbox } from '../../components/ui/Choice';
import { PageHeader } from '../../components/ui/PageHeader';
import { Select } from '../../components/ui/Select';
import { formatMmPerMv, formatMmPerSec } from '../../copy/format';
import { ru } from '../../copy/ru';
import type { ProgressState, ThemeSetting } from '../../education/progress';
import { MAX_DAILY_GOAL } from '../../education/progress';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import { ProgressData } from './ProgressData';

const t = ru.settings;

type Settings = ProgressState['settings'];

const THEMES: ThemeSetting[] = ['system', 'light', 'dark'];
const SPEEDS: Settings['defaultSpeed'][] = [25, 50];
const GAINS: Settings['defaultGain'][] = [5, 10, 20];
const MODES: Settings['interpretationMode'][] = ['stepwise', 'quick'];
const GOALS = Array.from({ length: MAX_DAILY_GOAL }, (_, i) => i + 1);

export default function SettingsPage() {
  const { progress, actions } = useProgress();
  const { settings } = progress;
  return (
    <>
      <PageHeader title={t.title} lead={t.lead} />
      <Card title={t.appearance}>
        <div className="stack narrow">
          <Select
            inline
            label={t.theme}
            value={settings.theme}
            onChange={(e) => actions.setSettings({ theme: e.target.value as ThemeSetting })}
            data-testid={tid('theme-select')}
          >
            {THEMES.map((theme) => (
              <option key={theme} value={theme}>
                {t.themes[theme]}
              </option>
            ))}
          </Select>
          <Checkbox
            checked={settings.reduceMotion}
            onChange={(e) => actions.setSettings({ reduceMotion: e.target.checked })}
            data-testid={tid('reduce-motion-toggle')}
          >
            {t.reduceMotion}
          </Checkbox>
        </div>
      </Card>
      <Card title={t.viewer}>
        <div className="stack narrow">
          <Select
            inline
            label={t.speed}
            value={settings.defaultSpeed}
            onChange={(e) =>
              actions.setSettings({ defaultSpeed: Number(e.target.value) as Settings['defaultSpeed'] })
            }
            data-testid={tid('default-speed-select')}
          >
            {SPEEDS.map((speed) => (
              <option key={speed} value={speed}>
                {formatMmPerSec(speed)}
              </option>
            ))}
          </Select>
          <Select
            inline
            label={t.gain}
            value={settings.defaultGain}
            onChange={(e) =>
              actions.setSettings({ defaultGain: Number(e.target.value) as Settings['defaultGain'] })
            }
            data-testid={tid('default-gain-select')}
          >
            {GAINS.map((gain) => (
              <option key={gain} value={gain}>
                {formatMmPerMv(gain)}
              </option>
            ))}
          </Select>
          <div className="row-between">
            <p data-testid={tid('calibration-status')}>
              {ru.calibration.status(settings.screenCalibrationPxPerMm ?? null)}
            </p>
            <LinkButton href={buildHash('calibration')}>{t.openCalibration}</LinkButton>
          </div>
        </div>
      </Card>
      <Card title={t.learning}>
        <div className="stack narrow">
          <Select
            inline
            label={t.interpretation}
            value={settings.interpretationMode}
            onChange={(e) =>
              actions.setSettings({ interpretationMode: e.target.value as Settings['interpretationMode'] })
            }
            data-testid={tid('interpretation-mode-select')}
          >
            {MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t.interpretations[mode]}
              </option>
            ))}
          </Select>
          <p className="small muted">{t.interpretationHint}</p>
          <Select
            inline
            label={t.goal}
            value={settings.dailyGoal}
            onChange={(e) => actions.setSettings({ dailyGoal: Number(e.target.value) })}
            data-testid={tid('daily-goal-select')}
          >
            {GOALS.map((goal) => (
              <option key={goal} value={goal}>
                {t.goalCases(goal)}
              </option>
            ))}
          </Select>
        </div>
      </Card>
      <ProgressData />
    </>
  );
}
