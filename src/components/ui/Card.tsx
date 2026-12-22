import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import styles from './Card.module.css';

interface CardProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: string;
  /** Short fact or link on the title line. */
  aside?: ReactNode;
}

export function Card({ title, aside, className, children, ...rest }: CardProps) {
  return (
    <section className={cx(styles.card, className)} {...rest}>
      {title && (
        <div className={styles.head}>
          <h2>{title}</h2>
          {aside && <div className="small muted">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
