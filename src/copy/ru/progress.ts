import { countRu, formatDate, formatNumber } from '../format';

const DAYS = ['день', 'дня', 'дней'] as const;
const XP = ['очко', 'очка', 'очков'] as const;

export const progress = {
  title: 'Прогресс',
  lead: 'Результаты по разделам и случаи, которые стоит разобрать следующими. Данные хранятся только в этом браузере.',
  history: 'История результатов',
  achievements: 'Достижения',
  average: 'Среднее освоение',
  averageNote: 'по случаям и проверкам знаний',
  target: 'Сложность следующих случаев',
  targetNote: 'подбирается по вашим результатам',
  due: 'К повторению',
  dueNote: 'заданий с ошибками на сегодня',
  solved: 'Решено случаев',
  solvedNote: (datasets: number) => `из ${countRu(datasets, ['набора', 'наборов', 'наборов'])} данных`,
  calendar: 'Цель на день и серия',
  streakNow: (days: number) => `Дней подряд с решёнными случаями: ${formatNumber(days)}.`,
  streakNote: (best: number) => `Лучшая серия: ${countRu(best, DAYS)}.`,
  day: (date: string, solved: number, goal: number) => `${date}: решено ${solved} из ${goal}`,
  calendarNote: (goal: number) =>
    `Последние 28 дней: под числом месяца — сколько случаев решено. Залиты дни, когда цель (${goal}) выполнена.`,
  accuracy: 'Точность измерений',
  accuracyNote: 'Насколько ваши измерения в среднем отличаются от эталона записи.',
  accuracyEmpty:
    'Пока нет измерений. Они появятся, когда вы заполните интервалы в пошаговом разборе записи с эталоном.',
  measurement: 'Показатель',
  averageError: 'Средняя ошибка',
  measured: 'Измерений',
  toReview: 'Повторить ошибки',
  mastery: 'Освоение разделов',
  masteryEmpty: 'Пока нет результатов. Решите любой случай или пройдите проверку знаний в модуле.',
  masteryNote: 'Слабые разделы — не выше 60% после трёх и более попыток.',
  weak: 'Стоит повторить',
  attempts: (count: number) => countRu(count, ['попытка', 'попытки', 'попыток']),
  recommendations: 'Что разобрать дальше',
  level: (level: number) => `Уровень ${level}`,
  xp: (xp: number) => `Опыт: ${countRu(xp, XP)}`,
} as const;

export const history = {
  title: 'История результатов',
  lead: 'Сессии и результаты по случаям. Данные хранятся только в этом браузере.',
  back: 'Прогресс',
  sessions: 'Сессии',
  cases: 'Случаи',
  noSessions: 'Сессий пока нет. Начните с ежедневного набора.',
  filter: 'Режим',
  allModes: 'Все режимы',
  noneOfMode: 'В этом режиме результатов нет.',
  noCases: 'Решённых случаев пока нет.',
  toPractice: 'Открыть практику',
  columns: {
    ecg: 'ЭКГ',
    attempts: 'Попытки',
    best: 'Лучший результат',
    last: 'Последний результат',
  },
  casePoints: (score: number) => formatNumber(score, Number.isInteger(score) ? 0 : 1),
} as const;

export const achievements = {
  title: 'Достижения',
  back: 'Прогресс',
  lead: (done: number, total: number) => `Получено ${done} из ${total}.`,
  level: (level: number) => `До уровня ${level}`,
  toNext: (into: number, need: number) =>
    `${formatNumber(into)} из ${countRu(need, ['очка', 'очков', 'очков'])} опыта`,
  earned: (iso: string) => `получено ${formatDate(iso)}`,
  notEarned: 'не получено',
} as const;
