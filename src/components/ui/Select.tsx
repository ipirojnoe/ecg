import { useId, type ReactNode, type SelectHTMLAttributes } from 'react';
import { cx } from './cx';
import styles from './Field.module.css';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  /** Label and control on one line, for settings rows. */
  inline?: boolean;
  children: ReactNode;
}

export function Select({ label, inline = false, children, ...rest }: SelectProps) {
  const id = useId();
  return (
    <div className={cx(styles.field, inline && styles.inline)}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <select id={id} className={styles.control} {...rest}>
        {children}
      </select>
    </div>
  );
}
