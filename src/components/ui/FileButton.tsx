import type { ComponentProps, ReactNode } from 'react';
import buttonStyles from './Button.module.css';
import { cx } from './cx';
import styles from './FileButton.module.css';

type FileButtonProps = Omit<ComponentProps<'input'>, 'type'> & { children: ReactNode };

/** File input that looks like a button. The input itself stays focusable and opens the file window. */
export function FileButton({ children, ...rest }: FileButtonProps) {
  return (
    <label className={cx(buttonStyles.button, styles.file)}>
      {children}
      <input type="file" className="visually-hidden" {...rest} />
    </label>
  );
}
