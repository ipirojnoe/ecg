import { IconButton } from '../../components/ui/IconButton';
import { Icon } from '../../components/ui/Icon';
import { ru } from '../../copy/ru';
import { tid } from '../../testing/testIds';
import styles from './Viewer.module.css';

const t = ru.ecg;

/** One key as it looks on the keyboard; an arrow is drawn and named for a screen reader. */
function Key({ name }: { name: string }) {
  if (!(name in t.arrowKeys)) return <kbd>{name}</kbd>;
  const arrow = name as keyof typeof t.arrowKeys;
  return (
    <kbd>
      <Icon name={arrow} size={14} />
      <span className="visually-hidden">{t.arrowKeys[arrow]}</span>
    </kbd>
  );
}

/** Part of the viewer, not a dialog: the keys can be tried while the list is open, also in full screen. */
export function KeyboardHelp({ onClose }: { onClose: () => void }) {
  return (
    <section className={styles.help} aria-label={t.helpTitle} data-testid={tid('ecg-keyboard-help')}>
      <div className="row-between">
        <strong>{t.helpTitle}</strong>
        <IconButton icon="close" label={ru.common.close} onClick={onClose} />
      </div>
      <p>{t.helpIntro}</p>
      <dl className={styles.keys}>
        {t.helpKeys.map(({ held, keys, action }) => (
          <div key={action}>
            <dt>
              {held && (
                <>
                  <Key name={held} />
                  {' + '}
                </>
              )}
              {keys.map((key) => (
                <Key key={key} name={key} />
              ))}
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
