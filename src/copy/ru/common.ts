import { formatDate, formatNumber, formatPoints } from '../format';

export const common = {
  appName: 'ЭКГ-Тренажёр',
  close: 'Закрыть',
  cancel: 'Отмена',
  loading: 'Загрузка',
  loadError: 'Не удалось загрузить данные. Проверьте соединение и нажмите «Повторить».',
  retry: 'Повторить',
  practiceTopic: 'Практика по теме',
  sheetKeys: 'Стрелки вверх и вниз меняют высоту панели, Escape сворачивает её',
  pass: 'зачёт',
  fail: 'повторить',
  points: (score: number, max: number) => `${formatPoints(score)} из ${formatNumber(max)}`,
  columns: { date: 'Дата', mode: 'Режим', score: 'Баллы', result: 'Результат', outcome: 'Итог' },
} as const;

export const notFound = {
  title: 'Страница не найдена',
  lead: 'Такого адреса в тренажёре нет. Возможно, ссылка устарела или в ней опечатка.',
  home: 'На главную',
  case: 'Такой ЭКГ в тренажёре нет.',
  toLibrary: 'Открыть библиотеку ЭКГ',
  topic: 'Такой темы в справочнике нет.',
  toReference: 'Открыть справочник',
  module: 'Такого модуля в программе нет.',
  toLearn: 'Открыть программу обучения',
} as const;

export const citation = {
  footnote: (n: number) => `Источник ${n}`,
  manySources: (count: number) => `источники: ${count}`,
  quotes: (count: number) => `Цитаты (${count})`,
  sources: 'Источники',
  notExpertReviewed: 'не проверено врачом',
  locator: (locator: string) => `Раздел: ${locator}`,
  retrieved: (date: string) => `Получено ${formatDate(date)}`,
  open: 'Открыть источник',
  quoteChecked: 'цитата сверена автоматически',
  quoteNotChecked: 'цитата не сверена',
  limits: 'Ограничения:',
} as const;
