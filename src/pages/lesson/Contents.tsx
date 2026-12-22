import { Disclosure } from '../../components/ui/Disclosure';
import { ru } from '../../copy/ru';
import { useScreenSize } from '../../hooks/useMediaQuery';
import styles from './Lesson.module.css';

const t = ru.lesson;

/** Addresses of the application are hashes, so a part of the page is opened by its element and not by a link. */
function openPart(id: string): void {
  const part = document.getElementById(id);
  part?.scrollIntoView?.({ block: 'start' });
  part?.focus({ preventScroll: true });
}

/** Contents of the lesson: at the side on a wide screen, folded above the text on a narrow one. */
export function Contents({ parts }: { parts: { id: string; title: string }[] }) {
  const wide = useScreenSize() === 'desktop';
  const list = (
    <ol className={styles.contents}>
      {parts.map(({ id, title }) => (
        <li key={id}>
          <button type="button" onClick={() => openPart(id)}>
            {`${title} `}
          </button>
        </li>
      ))}
    </ol>
  );
  if (!wide) return <Disclosure summary={t.contents}>{list}</Disclosure>;
  return (
    <nav className={styles.aside} aria-label={t.contents}>
      <h2 className="small muted">{t.contents}</h2>
      {list}
    </nav>
  );
}
