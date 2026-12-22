import { useEffect, useRef, type ReactNode } from 'react';
import { tid } from '../../testing/testIds';
import { routeDef, type RouteId } from '../routes';
import { Footer } from './Footer';
import { MobileNav } from './PrimaryNav';
import { SkipLink } from './SkipLink';
import { StorageWarning } from './StorageWarning';
import { TopBar } from './TopBar';
import styles from './Shell.module.css';

interface AppShellProps {
  routeId: RouteId;
  /** Identity of the open page: a change means that the user moved to another page. */
  pageKey: string;
  children: ReactNode;
}

export function AppShell({ routeId, pageKey, children }: AppShellProps) {
  const mainRef = useRef<HTMLElement | null>(null);
  const shownKey = useRef(pageKey);

  // A new page starts from its top, and screen readers continue from its content. The first page keeps the
  // default position, so that Tab reaches the skip link first.
  useEffect(() => {
    if (shownKey.current === pageKey) return;
    shownKey.current = pageKey;
    window.scrollTo({ top: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [pageKey]);

  return (
    <div className={styles.shell} data-testid={tid('app-shell')}>
      <SkipLink onActivate={() => mainRef.current?.focus()} />
      <TopBar routeId={routeId} />
      <StorageWarning />
      <main id="main" ref={mainRef} className={styles.main} tabIndex={-1}>
        {children}
      </main>
      <Footer />
      <MobileNav active={routeDef(routeId).nav} />
    </div>
  );
}
