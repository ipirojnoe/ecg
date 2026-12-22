import type { ReactNode } from 'react';
import { common } from '../../copy/ru/common';
import { tid } from '../../testing/testIds';
import { Button, LinkButton } from './Button';
import { cx } from './cx';
import { Skeleton } from './Skeleton';
import styles from './StateBlock.module.css';

export function LoadingState({ label = common.loading, lines }: { label?: string; lines?: number }) {
  return (
    <div role="status" data-testid={tid('state-loading')}>
      <span className="visually-hidden">{label}</span>
      <Skeleton lines={lines} />
    </div>
  );
}

export function ErrorState({
  message = common.loadError,
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div className={cx(styles.state, styles.error)} role="alert" data-testid={tid('state-error')}>
      <p>{message}</p>
      {onRetry && (
        <Button onClick={onRetry} data-testid={tid('state-retry')}>
          {common.retry}
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className={styles.state} data-testid={tid('state-empty')}>
      <p className="muted">{message}</p>
      {children}
    </div>
  );
}

/** The address is valid, but there is no such case, topic or module. */
export function NotFoundState({ message, href, action }: { message: string; href: string; action: string }) {
  return (
    <div className={styles.state} data-testid={tid('state-not-found')}>
      <p>{message}</p>
      <LinkButton href={href}>{action}</LinkButton>
    </div>
  );
}
