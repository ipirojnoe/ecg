import type { CSSProperties, Ref } from 'react';
import { ScrollRegion } from '../../components/ui/ScrollRegion';
import styles from './CalibrationRuler.module.css';

interface CalibrationRulerProps {
  /** Length on the screen in CSS pixels. */
  width: number;
  label: string;
  testId: string;
  ref?: Ref<HTMLDivElement>;
}

/** Bar with ten marks, to be measured with a real ruler. It scrolls on narrow screens and never shrinks. */
export function CalibrationRuler({ width, label, testId, ref }: CalibrationRulerProps) {
  return (
    <ScrollRegion label={label}>
      <div
        ref={ref}
        className={styles.ruler}
        role="img"
        aria-label={label}
        data-testid={testId}
        style={{ width: `${width}px` }}
      />
    </ScrollRegion>
  );
}

interface SampleProps {
  pxPerMm: number;
  label: string;
  testId: string;
}

/** Width of a bank card by ISO/IEC 7810 ID-1. */
export const CARD_MM = 85.6;

/** Outline of a bank card, to be compared with a real one laid on the screen. */
export function CardOutline({ pxPerMm, label, testId }: SampleProps) {
  return (
    <ScrollRegion label={label}>
      <div
        className={styles.card}
        role="img"
        aria-label={label}
        data-testid={testId}
        style={{ width: `${CARD_MM * pxPerMm}px` }}
      />
    </ScrollRegion>
  );
}

/** Piece of ECG paper in its real size. */
export function GridSample({ pxPerMm, widthMm, label, testId }: SampleProps & { widthMm: number }) {
  return (
    <ScrollRegion label={label}>
      <div
        className={styles.grid}
        role="img"
        aria-label={label}
        data-testid={testId}
        style={{ '--mm': `${pxPerMm}px`, width: `${widthMm * pxPerMm}px` } as CSSProperties}
      />
    </ScrollRegion>
  );
}
