import type { HTMLAttributes } from 'react';
import { difficultyLabel } from '../../copy/labels';
import { cx } from './cx';
import styles from './Badge.module.css';

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export function Badge({
  tone = 'neutral',
  className,
  ...rest
}: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cx(styles.badge, tone !== 'neutral' && styles[tone], className)} {...rest} />;
}

/** Every row has a difficulty, so it is plain text: a badge marks what differs. */
export function DifficultyBadge({ difficulty }: { difficulty: number }) {
  return <span className="small muted">{difficultyLabel(difficulty)}</span>;
}
