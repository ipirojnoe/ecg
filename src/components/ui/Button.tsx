import type { ComponentProps } from 'react';
import { cx } from './cx';
import styles from './Button.module.css';

type Variant = 'secondary' | 'primary' | 'quiet' | 'danger';

const VARIANT_CLASS: Record<Variant, string | undefined> = {
  secondary: undefined,
  primary: styles.primary,
  quiet: styles.quiet,
  danger: styles.danger,
};

type ButtonProps = ComponentProps<'button'> & { variant?: Variant };

export function Button({ variant = 'secondary', className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={cx(styles.button, VARIANT_CLASS[variant], className)} {...rest} />;
}

type LinkButtonProps = ComponentProps<'a'> & { href: string; variant?: Variant };

/** A link that looks like a button: it navigates, so it stays an <a>. */
export function LinkButton({ variant = 'secondary', className, children, ...rest }: LinkButtonProps) {
  return (
    <a className={cx(styles.button, VARIANT_CLASS[variant], className)} {...rest}>
      {children}
    </a>
  );
}
