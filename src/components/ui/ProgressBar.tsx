import styles from './Bar.module.css';

/** Progress of a finite activity. `label` is the accessible name; the visible numbers stand next to the bar. */
export function ProgressBar({ value, label, testId }: { value: number; label: string; testId?: string }) {
  const percent = Math.min(100, Math.max(0, Math.round(value)));
  return (
    <div
      className={styles.track}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      data-testid={testId}
    >
      <span className={styles.fill} style={{ width: `${percent}%` }} />
    </div>
  );
}
