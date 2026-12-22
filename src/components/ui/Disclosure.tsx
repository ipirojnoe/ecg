import { useState, type DetailsHTMLAttributes } from 'react';
import { Icon } from './Icon';
import styles from './Disclosure.module.css';

interface DisclosureProps extends DetailsHTMLAttributes<HTMLDetailsElement> {
  summary: string;
  /** The content is created when it is opened for the first time: for long lists that few readers open. */
  lazy?: boolean;
}

export function Disclosure({ summary, lazy = false, children, ...rest }: DisclosureProps) {
  const [shown, setShown] = useState(!lazy);
  return (
    <details {...rest} onToggle={(e) => e.currentTarget.open && setShown(true)}>
      <summary className={styles.summary}>
        <Icon name="forward" size={14} />
        {summary}
      </summary>
      <div className={styles.body}>{shown && children}</div>
    </details>
  );
}
