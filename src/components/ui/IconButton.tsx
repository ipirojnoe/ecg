import type { ComponentProps } from 'react';
import { Button } from './Button';
import { cx } from './cx';
import { Icon, type IconName } from './Icon';
import styles from './Button.module.css';

interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  icon: IconName;
  /** Accessible name: the button has no visible text. */
  label: string;
}

export function IconButton({ icon, label, className, ...rest }: IconButtonProps) {
  return (
    <Button variant="quiet" className={cx(styles.icon, className)} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </Button>
  );
}
