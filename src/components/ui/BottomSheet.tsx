import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { common } from '../../copy/ru/common';
import { cx } from './cx';
import { useModalFocus } from './useModalFocus';
import styles from './Overlay.module.css';

export const SHEET_POSITIONS = ['collapsed', 'half', 'full'] as const;
export type SheetPosition = (typeof SHEET_POSITIONS)[number];

interface BottomSheetProps {
  title: string;
  position: SheetPosition;
  onPositionChange: (position: SheetPosition) => void;
  children: ReactNode;
  /** Stands next to the handle in every position. */
  action?: ReactNode;
  testId?: string;
  handleTestId?: string;
}

/**
 * Panel at the bottom of a phone screen with three positions. Collapsed and half leave the content above usable;
 * full covers it and therefore behaves as a modal dialog. Keys on the handle: arrows, Home, End; Esc collapses.
 */
export function BottomSheet({
  title,
  position,
  onPositionChange,
  children,
  action,
  testId,
  handleTestId,
}: BottomSheetProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLButtonElement | null>(null);
  const bodyId = useId();
  const modal = position === 'full';
  const collapse = () => {
    onPositionChange('collapsed');
    handleRef.current?.focus();
  };
  useModalFocus(ref, modal, collapse);

  const move = (delta: number) => {
    const next = SHEET_POSITIONS[SHEET_POSITIONS.indexOf(position) + delta];
    if (next) onPositionChange(next);
  };
  const onHandleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp') move(1);
    else if (e.key === 'ArrowDown') move(-1);
    else if (e.key === 'Home') onPositionChange('full');
    else if (e.key === 'End') onPositionChange('collapsed');
    else return;
    e.preventDefault();
  };
  return (
    <div
      ref={ref}
      className={cx(styles.sheet, position !== 'collapsed' && styles[position])}
      role={modal ? 'dialog' : 'region'}
      aria-modal={modal || undefined}
      aria-label={title}
      data-sheet
      data-position={position}
      data-testid={testId}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && position === 'half') collapse();
      }}
    >
      <div className={styles.sheetHead}>
        <button
          ref={handleRef}
          type="button"
          className={styles.handle}
          aria-expanded={position !== 'collapsed'}
          aria-controls={bodyId}
          aria-description={common.sheetKeys}
          data-testid={handleTestId}
          onClick={() => onPositionChange(position === 'collapsed' ? 'half' : 'collapsed')}
          onKeyDown={onHandleKeyDown}
        >
          {title}
        </button>
        {action}
      </div>
      <div id={bodyId} className={styles.sheetBody} hidden={position === 'collapsed'}>
        {children}
      </div>
    </div>
  );
}
