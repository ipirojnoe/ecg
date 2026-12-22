import {
  countRu,
  formatHz,
  formatMs,
  formatBpm,
  formatNumber,
  formatPercent,
  formatPoints,
  formatSeconds,
} from '../format';
import { datasetLabel } from '../labels';

const digits = (value: number) => (Number.isInteger(value) ? 0 : 1);
const inUnit = (value: number, unit: string) =>
  unit === 'bpm' ? formatBpm(value, digits(value)) : formatMs(value, digits(value));

/** Minutes make half an hour readable; the exact length stays beside them. */
const duration = (seconds: number) => {
  const exact = formatSeconds(seconds, digits(seconds));
  return seconds < 120
    ? exact
    : `${countRu(Math.round(seconds / 60), ['минута', 'минуты', 'минут'])} (${exact})`;
};

/** «12 отведений, 10 с, 500 Гц» */
export const recordFacts = (record: {
  n_leads: number;
  duration_seconds: number;
  sampling_frequency_hz: number;
}) =>
  [
    countRu(record.n_leads, ['отведение', 'отведения', 'отведений']),
    duration(record.duration_seconds),
    formatHz(record.sampling_frequency_hz),
  ].join(', ');

export const caseView = {
  loadingCase: 'Загрузка случая',
  loadingRecord: 'Загрузка записи ЭКГ',
  loadError: 'Не удалось загрузить случай. Проверьте соединение и нажмите «Повторить».',
  recordError: 'Не удалось загрузить запись ЭКГ. Проверьте соединение и нажмите «Повторить».',
  back: 'Режимы практики',
  age: 'Возраст',
  sex: 'Пол',
  height: 'Рост',
  weight: 'Вес',
  cm: (value: number) => `${formatNumber(value)}\u00a0см`,
  kg: (value: number) => `${formatNumber(value)}\u00a0кг`,
  medications: 'Препараты',
  recordingNotes: 'Качество записи',
  sourceComments: 'Комментарий из источника',
  translated: (original: string) => `В источнике: ${original}`,
  provenance: 'Происхождение записи',
  dataset: (id: string, version: string) => `Набор данных: ${datasetLabel(id)} (${id}), версия ${version}`,
  originalId: (id: string) => `Номер записи в источнике: ${id}`,
  doi: (doi: string) => `DOI: ${doi}`,
  sourceRecord: 'Исходная запись:',
  license: (license: string) => `Лицензия: ${license}`,
  checksum: (hash: string) => `Контрольная сумма сигнала (SHA-256): ${hash}`,
  annotationSource: (source: string) => `Разметка: ${source}`,
  noAnnotations: 'нет',
  expertStatus: {
    not_expert_reviewed: 'Не проверено экспертом',
    disputed: 'Требует проверки',
    expert_reviewed: 'Проверено экспертом',
  },
  expertHint: {
    not_expert_reviewed: 'Ответ построен по меткам и разметке набора данных. Врач его не проверял.',
    disputed: 'Ответ этого случая вызывает вопросы. Подробности будут в разборе.',
    expert_reviewed: 'Ответ этого случая проверил врач.',
  },
  panel: 'Протокол',
  quickPanel: 'Задания',
  reviewPanel: 'Разбор',
  openPanel: 'Открыть сбоку',
  panelStep: (step: number, total: number) => `Протокол, шаг ${step} из ${total}`,
  modeLabel: 'Режим ответа',
  stepwise: 'Пошагово',
  quick: 'Быстро',
  points: (weight: number) => countRu(weight, ['балл', 'балла', 'баллов']),
  scoring: 'Как считаются баллы',
  value: 'Ваше измерение',
  submit: 'Проверить',
  submitted: 'Ответ принят. Разбор откроется после завершения экзамена.',
  retry: 'Решить заново',
  hint: (used: number, total: number) => `Подсказка (${used} из ${total})`,
  hintCost: 'Подсказки уменьшают очки опыта, но не оценку ответа.',
  next: 'Следующий случай',
  toTheory: 'Теория по теме',
  toCompare: 'Сравнить ЭКГ',
} as const;

const STEPS = {
  rhythm: 'Ритм',
  rate: 'Частота сокращений',
  axis: 'Электрическая ось',
  intervals: 'Интервалы',
  st_t: 'Сегмент ST и зубец T',
  conclusion: 'Заключение',
} as const;

const FIELDS: Record<string, string> = {
  rhythm: 'Основной ритм',
  hr_bpm: 'ЧСС',
  axis_category: 'Электрическая ось',
  pq_ms: 'PQ (PR)',
  qrs_ms: 'QRS',
  qt_ms: 'QT',
  qtc_bazett_ms: 'QTc по Базетту',
  qtc_fridericia_ms: 'QTc по Фридеричиа',
  st_t: 'ST и T',
  free_text: 'Ваше заключение',
  rr_ms: 'RR',
};

export const protocol = {
  steps: STEPS,
  field: (id: string) => FIELDS[id] ?? id,
  units: { ms: 'мс', bpm: 'уд/мин' },
  graded: (points: number) => `Оценивается: ${countRu(points, ['балл', 'балла', 'баллов'])} за поле`,
  selfCheck: 'Самопроверка: на балл не влияет',
  notSelected: 'Не выбрано',
  insert: (value: number, unit: 'ms' | 'bpm') => `Подставить ${inUnit(value, unit)}`,
  insertLabel: (field: string, value: number, unit: 'ms' | 'bpm') =>
    `Подставить измерение в поле «${field}»: ${inUnit(value, unit)}`,
  freeText: 'Заключение своими словами (не оценивается)',
} as const;

const list = (labels: string[]) => (labels.length > 0 ? labels.join('; ') : 'не выбрано');

export const review = {
  title: 'Результат',
  score: (score: number, max: number, passing: number) =>
    `${formatPoints(score)} из ${formatNumber(max)} баллов, зачёт с ${formatPercent(passing)}`,
  pass: 'Зачтено',
  fail: 'Не зачтено',
  counts: (full: number, partial: number, wrong: number) =>
    `Верных заданий: ${full}, верных частично: ${partial}, неверных: ${wrong}`,
  hints: (count: number) => `Подсказок: ${count}`,
  time: (seconds: number) =>
    seconds < 60
      ? `Время: ${formatNumber(seconds)}\u00a0с`
      : `Время: ${formatNumber(Math.floor(seconds / 60))}\u00a0мин ${formatNumber(seconds % 60)}\u00a0с`,
  taskScore: (score: number, weight: number) => `${formatPoints(score)} из ${formatNumber(weight)}`,
  status: { correct: 'Верно', partial: 'Верно частично', incorrect: 'Неверно' },
  yours: 'Ваш ответ',
  reference: 'Эталон',
  answers: list,
  value: (value: number | null, unit: string) => (value === null ? 'не указан' : inUnit(value, unit)),
  tolerance: (value: number, unit: string) => `Допуск: ±\u00a0${inUnit(value, unit)}`,
  difference: (value: number, unit: string) => `Разница: ${inUnit(Math.abs(value), unit)}`,
  showOnEcg: 'Показать на ЭКГ',
  showLabel: (name: string) => `Показать на ЭКГ: ${name}`,
  options: 'Пояснения к вариантам',
  otherOptions: (count: number) => `Остальные варианты (${count})`,
  marks: { correct: 'верный', wrong: 'выбран ошибочно', missed: 'пропущен' },
  protocolTitle: 'Протокол по шагам',
  selfCheckTitle: 'Самопроверка',
  selfCheckNote: 'Эталона для этих полей нет: сверьтесь с объяснением.',
  yourConclusion: 'Ваше заключение',
  referenceFindings: 'Находки по эталону',
  machine: 'Автоматическое заключение аппарата',
  machineNote: 'Это не заключение врача. На оценку оно не влияет.',
  disputedTitle: 'Ответ требует проверки',
  explanation: 'Объяснение',
  topics: 'Темы этой записи:',
  sections: 'Разделы:',
  noTopics: 'диагностические метки для этой записи не назначались',
  technical: 'Метки набора данных',
  mappedTopic: (name: string, id: string, label: string) => `${name} (${id}), метка источника: ${label}`,
  criteria: (ids: string[]) => `Критерии заданий: ${ids.join(', ')}`,
  mappingNotes: 'Примечания к сопоставлению меток (исходный текст):',
  limitations: 'Ограничения и предупреждения',
  percent: (value: number) => formatPercent(value),
} as const;
