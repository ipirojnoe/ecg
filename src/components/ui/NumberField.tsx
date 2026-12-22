import { useId, type InputHTMLAttributes } from 'react';
import styles from './Field.module.css';

interface NumberFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  label: string;
  unit?: string;
  onValueChange: (value: string) => void;
}

export function NumberField({ label, unit, onValueChange, ...rest }: NumberFieldProps) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <div className={styles.numberRow}>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          className={styles.control}
          onChange={(e) => onValueChange(e.target.value)}
          {...rest}
        />
        {unit && <span className={styles.label}>{`${unit} `}</span>}
      </div>
    </div>
  );
}
