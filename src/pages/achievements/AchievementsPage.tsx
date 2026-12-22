import { buildHash } from '../../app/routes';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { ru } from '../../copy/ru';
import { ACHIEVEMENT_DEFINITIONS, levelFromXp } from '../../education/progress';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import styles from './AchievementsPage.module.css';

const t = ru.achievements;

export default function AchievementsPage() {
  const { xp, achievements } = useProgress().progress;
  const { level, intoLevel, need, progress } = levelFromXp(xp);
  const earned = ACHIEVEMENT_DEFINITIONS.filter((a) => achievements[a.id]).length;
  return (
    <>
      <PageHeader
        title={t.title}
        lead={t.lead(earned, ACHIEVEMENT_DEFINITIONS.length)}
        back={{ href: buildHash('progress'), label: t.back }}
      />
      <Card>
        <div className="stack-sm">
          <div className="row-between">
            <strong>{ru.progress.level(level)}</strong>
            <span className="small muted">{t.toNext(intoLevel, need)}</span>
          </div>
          <ProgressBar value={progress * 100} label={t.level(level + 1)} />
        </div>
      </Card>
      <ul className={styles.list}>
        {ACHIEVEMENT_DEFINITIONS.map(({ id, title, description }) => {
          const date = achievements[id];
          return (
            <li
              key={id}
              className={styles.item}
              data-earned={Boolean(date)}
              data-testid={tid('achievement-{achievementId}', { achievementId: id })}
            >
              <strong>{title}</strong>
              <p className="small">{description}</p>
              <p className="small muted">{date ? t.earned(date) : t.notEarned}</p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
