import { countRu, formatNumber } from '../format';
import { common } from './common';

export const shell = {
  documentTitle: (page: string) => `${page} — ${common.appName}`,
  skipLink: 'Перейти к содержимому',
  primaryNav: 'Основная навигация',
  back: 'Назад',
  more: 'Ещё',
  nav: {
    home: 'Главная',
    learn: 'Обучение',
    practice: 'Практика',
    reference: 'Справочник',
    progress: 'Прогресс',
    sources: 'Источники',
    settings: 'Настройки',
    about: 'О проекте',
  },
  /** Titles of the routes: browser tab and the top bar of the phone layout. */
  routes: {
    home: 'Главная',
    learn: 'Обучение',
    lesson: 'Урок',
    practice: 'Практика',
    library: 'Библиотека ЭКГ',
    session: 'Практика',
    case: 'Разбор ЭКГ',
    compare: 'Сравнение ЭКГ',
    reference: 'Справочник',
    topic: 'Справочник',
    progress: 'Прогресс',
    history: 'История',
    achievements: 'Достижения',
    sources: 'Источники',
    settings: 'Настройки',
    calibration: 'Калибровка экрана',
    about: 'О проекте',
    'not-found': 'Страница не найдена',
  },
  dailyGoal: (done: number, goal: number) => `${formatNumber(done)} / ${formatNumber(goal)}`,
  dailyGoalName: 'Цель на сегодня:',
  dailyGoalHint: (done: number, goal: number) => `Цель на сегодня: решено ${done} из ${goal}`,
  streak: (days: number) => countRu(days, ['день', 'дня', 'дней']),
  streakName: 'Серия:',
  streakHint: (days: number) => `Дней занятий подряд: ${days}`,
  toDark: 'Включить тёмную тему',
  toLight: 'Включить светлую тему',
  pageError: 'Не удалось открыть страницу. Проверьте соединение и нажмите «Повторить».',
  disclaimer: 'Учебный тренажёр. Не является медицинским изделием.',
  storageWarning: {
    blocked:
      'Прогресс не сохраняется: браузер запретил запись. Экспортируйте прогресс в настройках, чтобы не потерять его.',
    damaged:
      'Сохранённый прогресс повреждён, прочитать его не удалось. Чтобы не стереть его, новые результаты не сохраняются, пока вы не загрузите файл экспорта или не сбросите прогресс в настройках.',
  },
  storageExport: 'Открыть настройки',
  storageHide: 'Скрыть',
} as const;
