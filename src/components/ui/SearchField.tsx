import { useId, type InputHTMLAttributes } from 'react';
import styles from './Field.module.css';

interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  label: string;
  onValueChange: (value: string) => void;
}

export function SearchField({ label, onValueChange, ...rest }: SearchFieldProps) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="search"
        className={styles.control}
        onChange={(e) => onValueChange(e.target.value)}
        {...rest}
      />
    </div>
  );
}
