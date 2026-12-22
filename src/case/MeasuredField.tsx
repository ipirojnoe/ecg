import { Button } from '../components/ui/Button';
import { NumberField } from '../components/ui/NumberField';
import { ru } from '../copy/ru';
import type { IntervalKind } from '../ecg/evidence';
import type { MeasurementResult } from '../ecg/measurements';
import { measuredValue } from '../education/protocol';

const t = ru.protocol;

interface MeasuredFieldProps {
  label: string;
  unit: 'ms' | 'bpm';
  /** Interval that gives this value; null for calculated values. */
  interval: IntervalKind | null;
  measurement: MeasurementResult | null;
  value: string | number | null | undefined;
  onValueChange: (value: string) => void;
  testId?: string;
}

/** A number that can be typed in or taken from the measurement on the ECG. */
export function MeasuredField(props: MeasuredFieldProps) {
  const { label, unit, interval, measurement, value, onValueChange, testId } = props;
  const measured = measuredValue(interval, unit, measurement);
  return (
    <div className="stack-sm">
      <NumberField
        label={label}
        unit={t.units[unit]}
        min={0}
        step="any"
        value={String(value ?? '')}
        onValueChange={onValueChange}
        data-testid={testId}
      />
      {measured !== null && String(measured) !== String(value ?? '') && (
        <div>
          <Button
            aria-label={t.insertLabel(label, measured, unit)}
            onClick={() => onValueChange(String(measured))}
          >
            {t.insert(measured, unit)}
          </Button>
        </div>
      )}
    </div>
  );
}
