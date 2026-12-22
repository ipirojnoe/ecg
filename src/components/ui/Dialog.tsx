import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { common } from '../../copy/ru/common';
import { tid } from '../../testing/testIds';
import { Button } from './Button';
import { cx } from './cx';
import { IconButton } from './IconButton';
import { useModalFocus } from './useModalFocus';
import styles from './Overlay.module.css';

interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}

function ModalLayer({
  title,
  onClose,
  children,
  testId,
  drawer,
}: Omit<DialogProps, 'open'> & { drawer?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  useModalFocus(ref, true, onClose);
  return createPortal(
    <div
      className={cx(styles.backdrop, drawer && styles.drawerBackdrop)}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={drawer ? styles.drawer : styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
      >
        <div className={styles.head}>
          <h2 id={titleId}>{title}</h2>
          {drawer && <IconButton icon="close" label={common.close} onClick={onClose} />}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Dialog({ open, ...rest }: DialogProps) {
  return open ? <ModalLayer {...rest} /> : null;
}

/** Modal panel at the right edge of the screen. */
export function Drawer({ open, ...rest }: DialogProps) {
  return open ? <ModalLayer drawer {...rest} /> : null;
}

interface ConfirmDialogProps extends Omit<DialogProps, 'testId' | 'onClose'> {
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  acceptTestId?: string;
}

/** Question before an action that cannot be undone. Focus starts on «Отмена». */
export function ConfirmDialog({
  confirmLabel,
  onConfirm,
  onCancel,
  acceptTestId = tid('confirm-dialog-accept'),
  children,
  ...rest
}: ConfirmDialogProps) {
  return (
    <Dialog {...rest} onClose={onCancel} testId={tid('confirm-dialog')}>
      {children}
      <div className={styles.actions}>
        <Button onClick={onCancel} data-testid={tid('confirm-dialog-cancel')}>
          {common.cancel}
        </Button>
        <Button variant="danger" onClick={onConfirm} data-testid={acceptTestId}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
