import { countRu, formatNumber, formatPercent } from '../format';

const RECORDS = ['цифровая запись', 'цифровые записи', 'цифровых записей'] as const;
const DATASETS = 'PTB-XL, LUDB, Chapman-Shaoxing, MIT-BIH, VFDB, QTDB и ECG Fragment Database';

export const home = {
  title: 'Учитесь читать реальные электрокардиограммы',
  lead: (records: number | null) =>
    `${records === null ? 'Цифровые записи' : countRu(records, RECORDS)} из открытых наборов ${DATASETS}. Задания составлены по врачебным меткам и ручной разметке этих записей.`,
  start: 'Начните с первого модуля',
  next: 'Продолжить обучение',
  startAction: 'Начать с модуля 1',
  nextAction: 'Продолжить',
  openProgram: 'Открыть программу',
  programDoneText: 'Проверьте себя на экзамене или решайте записи из библиотеки ЭКГ.',
  toExam: 'Перейти к экзамену',
  modulesDone: (done: number, total: number) => `пройдено модулей: ${done} из ${total}`,
  goal: 'Цель на сегодня',
  goalText: (done: number, goal: number) => `Решено сегодня: ${done} из ${goal}`,
  goalBar: 'Выполнение цели на сегодня',
  streak: (days: number) => `серия: ${countRu(days, ['день', 'дня', 'дней'])}`,
  dailySet: 'Ежедневный набор — три записи, одни и те же весь день.',
  dailyDone: 'Ежедневный набор выполнен.',
  dailyStart: 'Начать ежедневный набор',
  dailyOpen: 'Открыть выполненный набор',
  review: 'Повторение',
  reviewDue: (count: number) =>
    `${countRu(count, ['задание', 'задания', 'заданий'])} с ошибками пора решить ещё раз.`,
  reviewNone: 'Сегодня повторять нечего. Задания с результатом ниже 70% появятся здесь по расписанию.',
  reviewStart: 'Повторить ошибки',
  recommendations: 'Что разобрать дальше',
  firstCases:
    'Пока ответов мало, поэтому предлагаем записи подходящей сложности. После трёх заданий по разделу здесь появятся самые слабые разделы.',
  quizLeft: (answered: number, total: number) =>
    `Проверка знаний: отвечено на ${answered} из ${countRu(total, ['вопроса', 'вопросов', 'вопросов'])}`,
  toProgress: 'Прогресс по разделам',
  about: 'О тренажёре',
  aboutFacts: [
    'ЭКГ взяты из открытых наборов PhysioNet, у них есть врачебные метки или ручная разметка.',
    'Тренажёр только для учёбы. Это не медицинское изделие, ставить по нему диагнозы нельзя.',
    'Учебные тексты и ответы пока не проверены врачом-экспертом.',
  ],
  aboutMore: 'Подробнее о проекте',
} as const;

export const caseRow = {
  open: 'Открыть',
  measurements: 'эталонные измерения',
  solved: 'решён',
  withErrors: 'есть ошибки',
  topics: (names: string[]) =>
    names.length > 0 ? `Правильный ответ: ${names.join('; ')}` : 'Измерения по ручной разметке',
} as const;

export const learn = {
  title: 'Программа обучения',
  lead: 'Пять уровней: от основ электрофизиологии до сложных записей. В каждом модуле есть теория с цитатами, примеры ЭКГ, случаи для разбора и проверка знаний.',
  loadError: 'Не удалось загрузить программу обучения. Проверьте соединение и нажмите «Повторить».',
  start: 'Начать обучение',
  resume: 'Продолжить обучение',
  campaign: 'Режим кампании',
  done: (done: number, total: number) => `Пройдено модулей: ${done} из ${total}`,
  progressBar: 'Пройденные модули',
  level: (level: number, title: string) => `Уровень ${level}. ${title}`,
  levelDone: (done: number, total: number) => `${done} из ${total}`,
  moduleDone: (best: number) => `пройден, лучший результат ${formatPercent(best)}`,
  notPassed: (best: number) => `не зачтён, лучший результат ${formatPercent(best)}`,
  inProgress: (answered: number, total: number) => `в процессе: ${answered} из ${total}`,
  continueModule: 'Продолжить',
  bestResult: (percentage: number) => `лучший результат ${formatPercent(percentage)}`,
  moduleFacts: (minutes: number, examples: number, questions: number) =>
    [
      `около ${countRu(minutes, ['минуты', 'минут', 'минут'])}`,
      countRu(examples, ['пример ЭКГ', 'примера ЭКГ', 'примеров ЭКГ']),
      countRu(questions, ['вопрос', 'вопроса', 'вопросов']),
    ].join(', '),
  open: 'Открыть модуль',
  repeat: 'Повторить',
} as const;

/** An ECG that opens inside a text. */
export const example = {
  show: 'Показать ЭКГ',
  hide: 'Скрыть ЭКГ',
  openCase: 'Открыть случай',
} as const;

export const lesson = {
  back: 'Программа обучения',
  loading: 'Загрузка модуля',
  contents: 'Содержание урока',
  minutes: (minutes: number) => `около ${countRu(minutes, ['минуты', 'минут', 'минут'])}`,
  passed: 'модуль пройден',
  theory: 'Теория',
  examples: 'Примеры записей',
  examplesHint: 'Запись загрузится, когда вы нажмёте «Показать ЭКГ».',
  example: 'Пример ЭКГ',
  quiz: 'Проверка знаний',
  quizHint: 'Для зачёта нужно не меньше 70%. Время не ограничено.',
  quizQuestion: (index: number, prompt: string) => `${index}. ${prompt}`,
  check: 'Проверить ответы',
  retry: 'Пройти ещё раз',
  right: 'Верно',
  wrong: (share: number) => (share > 0 ? `Верно частично (${formatPercent(share)})` : 'Неверно'),
  correctAnswers: (ids: string[]) => `Правильные ответы: ${ids.join(', ')}`,
  correctCount: (count: number, total: number) =>
    `Верных ответов: ${formatNumber(count)} из ${formatNumber(total)}`,
  quizPassed: 'модуль зачтён',
  quizFailed: 'для зачёта нужно не меньше 70%',
  mistakes: 'Типичные ошибки',
  sources: 'Источники модуля',
  previous: 'Предыдущий модуль',
  next: 'Следующий модуль',
  pager: 'Соседние модули',
} as const;
