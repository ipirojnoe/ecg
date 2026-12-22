import { cloneElement, useId, useState, type HTMLAttributes, type ReactElement } from 'react';
import styles from './Overlay.module.css';

/** Short explanation of a control, shown on hover and on keyboard focus; Esc hides it. */
export function Tooltip({
  text,
  children,
}: {
  text: string;
  children: ReactElement<HTMLAttributes<HTMLElement>>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span
      className={styles.tooltipAnchor}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      {cloneElement(children, { 'aria-describedby': open ? id : undefined })}
      {open && (
        <span role="tooltip" id={id} className={styles.tooltip}>
          {text}
        </span>
      )}
    </span>
  );
}
