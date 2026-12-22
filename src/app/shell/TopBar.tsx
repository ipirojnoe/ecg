import { Icon } from '../../components/ui/Icon';
import { IconButton } from '../../components/ui/IconButton';
import { common } from '../../copy/ru/common';
import { shell } from '../../copy/ru/shell';
import { casesSolvedOn, todayIso } from '../../education/progress';
import { useProgress } from '../../state/ProgressContext';
import { useTheme } from '../../state/ThemeController';
import { tid } from '../../testing/testIds';
import { buildHash, parentRoute, routeDef, type RouteId } from '../routes';
import { MoreMenu } from './MoreMenu';
import { PrimaryNav } from './PrimaryNav';
import styles from './Shell.module.css';

/** Desktop: brand, sections, daily goal. Phone: «Назад», page name and «Ещё»; sections move to the bottom. */
export function TopBar({ routeId }: { routeId: RouteId }) {
  const { progress, actions } = useProgress();
  const theme = useTheme();
  const { nav } = routeDef(routeId);
  const parent = parentRoute(routeId);
  const solved = casesSolvedOn(progress, todayIso());
  const { dailyGoal } = progress.settings;
  const streak = progress.streak.current;
  return (
    <header className={styles.topBar}>
      <div className={styles.topBarInner}>
        <a className={styles.brand} href={buildHash('home')}>
          <Icon name="practice" size={26} />
          {common.appName}
        </a>
        <div className={styles.phoneTitle}>
          {parent && (
            <a className={styles.phoneBack} href={buildHash(parent)} aria-label={shell.back}>
              <Icon name="back" />
            </a>
          )}
          <span>{shell.routes[routeId]}</span>
        </div>
        <PrimaryNav active={nav} />
        <div className={styles.meta}>
          <a
            className={styles.metaItem}
            href={buildHash('home')}
            title={shell.dailyGoalHint(solved, dailyGoal)}
            data-testid={tid('header-daily-goal')}
          >
            <Icon name="check" size={16} />
            <span className="visually-hidden">{shell.dailyGoalName}</span>
            {shell.dailyGoal(solved, dailyGoal)}
          </a>
          <a
            className={styles.metaItem}
            href={buildHash('progress')}
            title={shell.streakHint(streak)}
            data-testid={tid('header-streak')}
          >
            <span className="visually-hidden">{shell.streakName}</span>
            {shell.streak(streak)}
          </a>
          <IconButton
            icon={theme === 'dark' ? 'sun' : 'moon'}
            label={theme === 'dark' ? shell.toLight : shell.toDark}
            data-testid={tid('theme-toggle')}
            onClick={() => actions.setSettings({ theme: theme === 'dark' ? 'light' : 'dark' })}
          />
        </div>
        <MoreMenu active={nav} />
      </div>
    </header>
  );
}
