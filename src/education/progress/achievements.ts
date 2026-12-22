import { levelFromXp } from './experience';
import type { ProgressState } from './model';

export const ACHIEVEMENT_DEFINITIONS: { id: string; title: string; description: string }[] = [
  {
    id: 'first-case',
    title: 'Первый пациент',
    description: 'Решить первый случай',
  },
  {
    id: 'first-pass',
    title: 'Верное заключение',
    description: 'Решить хотя бы один случай не меньше чем на 70 баллов',
  },
  {
    id: 'perfect-case',
    title: 'Точное заключение',
    description: 'Получить 100 баллов за случай',
  },
  { id: 'streak-3', title: 'Серия из 3 дней', description: 'Заниматься 3 дня подряд' },
  { id: 'level-2', title: 'Базовый уровень', description: 'Достичь 2-го уровня опыта' },
  {
    id: 'quiz-master',
    title: 'Знаток теории',
    description: 'Пройти проверку знаний модуля на 100%',
  },
  {
    id: 'review-clean',
    title: 'Работа над ошибками',
    description: 'Решить повторно случай, в котором была ошибка',
  },
  { id: 'five-cases', title: 'Пять случаев', description: 'Решить 5 случаев' },
  {
    id: 'multi-dataset',
    title: 'Разные источники',
    description: 'Решить случаи из 3 наборов данных',
  },
  { id: 'ten-tasks', title: 'Десять заданий', description: 'Выполнить 10 заданий' },
  { id: 'daily-done', title: 'Ежедневный набор', description: 'Завершить ежедневный набор' },
  { id: 'exam-pass', title: 'Экзамен сдан', description: 'Сдать экзамен' },
  { id: 'shift-complete', title: 'Смена завершена', description: 'Завершить клиническую смену' },
];

export function refreshAchievements(state: ProgressState, date: string): ProgressState {
  const next = structuredClone(state);
  const lvl = levelFromXp(next.xp).level;
  const attemptsTotal = Object.values(next.taskStats).reduce((a, t) => a + t.attempts, 0);
  const caseValues = Object.values(next.cases);
  const moduleValues = Object.values(next.moduleQuizzes);
  const checks: Record<string, boolean> = {
    'first-case': caseValues.length >= 1,
    'first-pass': caseValues.some((c) => c.passed),
    'perfect-case': caseValues.some((c) => c.bestScore >= 100),
    'streak-3': next.streak.best >= 3,
    'level-2': lvl >= 2,
    'quiz-master': moduleValues.some((m) => m.completed && m.bestPercentage >= 100),
    'review-clean': caseValues.some((c) => c.attempts >= 2 && c.passed),
    'five-cases': caseValues.length >= 5,
    'multi-dataset': next.datasetsPracticed.length >= 3,
    'ten-tasks': attemptsTotal >= 10,
    'daily-done': Object.values(next.daily).some((d) => d.completed),
    'exam-pass': next.sessions.some((s) => s.mode === 'exam' && s.passed),
    'shift-complete': next.sessions.some((s) => s.mode === 'shift' && s.passed),
  };
  for (const [id, unlocked] of Object.entries(checks)) {
    if (unlocked && !next.achievements[id]) next.achievements[id] = date;
  }
  return next;
}
