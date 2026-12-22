import type { InputHTMLAttributes, ReactNode } from 'react';
import styles from './Field.module.css';

type ChoiceProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { children: ReactNode };

export function Checkbox({ children, ...rest }: ChoiceProps) {
  return (
    <label className={styles.choice}>
      <input type="checkbox" {...rest} />
      <span>{children}</span>
    </label>
  );
}

export function Radio({ children, ...rest }: ChoiceProps & { name: string }) {
  return (
    <label className={styles.choice}>
      <input type="radio" {...rest} />
      <span>{children}</span>
    </label>
  );
}
