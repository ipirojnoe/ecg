import { useEffect, useId, useRef, useState } from 'react';
import { IconButton } from '../../components/ui/IconButton';
import { shell } from '../../copy/ru/shell';
import { tid } from '../../testing/testIds';
import { SECONDARY_NAV, buildHash, type NavId } from '../routes';
import styles from './Shell.module.css';

/** Secondary sections behind «Ещё». Closes on Esc, on a click outside and after a choice. */
export function MoreMenu({ active }: { active: NavId | null }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={styles.more}>
      <IconButton
        ref={buttonRef}
        icon="more"
        label={shell.more}
        aria-expanded={open}
        aria-controls={listId}
        data-testid={tid('nav-more')}
        onClick={() => setOpen((v) => !v)}
      />
      <ul id={listId} className={styles.moreList} hidden={!open}>
        {SECONDARY_NAV.map((id) => (
          <li key={id}>
            <a
              href={buildHash(id)}
              aria-current={active === id ? 'page' : undefined}
              data-testid={tid('nav-more-item-{navId}', { navId: id })}
              onClick={() => setOpen(false)}
            >
              {shell.nav[id]}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
