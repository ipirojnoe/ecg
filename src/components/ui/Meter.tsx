import { formatPercent } from '../../copy/format';
import styles from './Bar.module.css';

/** A measured share with its name: mastery of a section, best result. */
export function Meter({ value, label, note }: { value: number; label: string; note?: string }) {
  const percent = Math.min(100, Math.max(0, Math.round(value)));
  const text = note ? `${formatPercent(percent)}, ${note}` : formatPercent(percent);
  return (
    <div>
      <div className={styles.meterHead}>
        <span>{label}</span>
        <span className="muted">{text}</span>
      </div>
      <div
        className={styles.track}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={text}
      >
        <span className={styles.fill} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
