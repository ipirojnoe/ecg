import type { HTMLAttributes } from 'react';
import { cx } from './cx';
import styles from './ScrollRegion.module.css';

/** Wide content (table, ruler, raw data) that scrolls inside the page; focusable, so the arrow keys scroll it. */
export function ScrollRegion({
  label,
  className,
  ...rest
}: Omit<HTMLAttributes<HTMLDivElement>, 'role' | 'tabIndex'> & { label: string }) {
  return (
    <div className={cx(styles.region, className)} role="region" aria-label={label} tabIndex={0} {...rest} />
  );
}
