import { Icon } from '../../components/ui/Icon';
import { shell } from '../../copy/ru/shell';
import { tid } from '../../testing/testIds';
import { PRIMARY_NAV, buildHash, type NavId } from '../routes';
import styles from './Shell.module.css';

interface NavProps {
  active: NavId | null;
}

export function PrimaryNav({ active }: NavProps) {
  return (
    <nav className={styles.primaryNav} aria-label={shell.primaryNav} data-testid={tid('nav-primary')}>
      {PRIMARY_NAV.map((id) => (
        <a
          key={id}
          href={buildHash(id)}
          aria-current={active === id ? 'page' : undefined}
          data-testid={tid('nav-item-{navId}', { navId: id })}
        >
          {shell.nav[id]}
        </a>
      ))}
    </nav>
  );
}

/** The same sections at the bottom of a phone screen. */
export function MobileNav({ active }: NavProps) {
  return (
    <nav className={styles.mobileNav} aria-label={shell.primaryNav} data-testid={tid('nav-mobile')}>
      {PRIMARY_NAV.map((id) => (
        <a
          key={id}
          href={buildHash(id)}
          aria-current={active === id ? 'page' : undefined}
          data-testid={tid('nav-mobile-item-{navId}', { navId: id })}
        >
          <Icon name={id} size={22} />
          {shell.nav[id]}
        </a>
      ))}
    </nav>
  );
}
