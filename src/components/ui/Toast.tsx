import { common } from '../../copy/ru/common';
import { tid } from '../../testing/testIds';
import { IconButton } from './IconButton';
import styles from './Overlay.module.css';

/** Confirmation of a finished action. It stays until closed, so nobody has to read against a timer. */
export function Toast({ message, onClose }: { message: string | null; onClose: () => void }) {
  return (
    <div role="status">
      {message && (
        <div className={styles.toast} data-testid={tid('toast')}>
          <span>{message}</span>
          <IconButton icon="close" label={common.close} onClick={onClose} />
        </div>
      )}
    </div>
  );
}
