import { Card } from '../../components/ui/Card';
import { cx } from '../../components/ui/cx';
import { formatDate } from '../../copy/format';
import { ru } from '../../copy/ru';
import { dailyHistory, todayIso, type ProgressState } from '../../education/progress';
import { tid } from '../../testing/testIds';
import styles from './ProgressPage.module.css';

const t = ru.progress;
const DAYS_SHOWN = 28;

/** Last four weeks: how many cases were solved on each day and whether the daily goal was reached. */
export function DailyCalendar({ progress }: { progress: ProgressState }) {
  const { dailyGoal } = progress.settings;
  const days = dailyHistory(progress, todayIso(), DAYS_SHOWN);
  return (
    <Card title={t.calendar} data-testid={tid('progress-calendar')}>
      <p>
        {t.streakNow(progress.streak.current)} {t.streakNote(progress.streak.best)}
      </p>
      <ol className={styles.calendar}>
        {days.map(({ date, solved }) => (
          <li
            key={date}
            className={cx(styles.day, solved >= dailyGoal ? styles.reached : solved > 0 && styles.started)}
            title={t.day(formatDate(date), solved, dailyGoal)}
          >
            <span className="visually-hidden">{`${t.day(formatDate(date), solved, dailyGoal)} `}</span>
            <span aria-hidden="true">{`${Number(date.slice(-2))} `}</span>
            <strong aria-hidden="true">{solved > 0 ? `${solved} ` : '\u00a0'}</strong>
          </li>
        ))}
      </ol>
      <p className="small muted">{t.calendarNote(dailyGoal)}</p>
    </Card>
  );
}
