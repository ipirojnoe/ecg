import type { MouseEvent } from 'react';
import { shell } from '../../copy/ru/shell';
import { tid } from '../../testing/testIds';
import styles from './Shell.module.css';

/** The hash is the address of the page, so the link moves the focus itself instead of navigating to #main. */
export function SkipLink({ onActivate }: { onActivate: () => void }) {
  const onClick = (e: MouseEvent) => {
    e.preventDefault();
    onActivate();
  };
  return (
    <a className={styles.skipLink} href="#main" onClick={onClick} data-testid={tid('skip-link')}>
      {shell.skipLink}
    </a>
  );
}
