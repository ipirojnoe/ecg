import { shell } from '../../copy/ru/shell';
import { tid } from '../../testing/testIds';
import { buildHash } from '../routes';
import styles from './Shell.module.css';

export function Footer() {
  return (
    <footer className={styles.footer} data-testid={tid('global-disclaimer')}>
      <span>{shell.disclaimer}</span>
      <a href={buildHash('about')}>{shell.nav.about}</a>
    </footer>
  );
}
