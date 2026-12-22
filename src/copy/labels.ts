/** Russian names for codes that come from the data files: difficulty, modes, datasets, sections, criteria. */
import type { Criterion } from '../medical/schemas';
import { formatNumber } from './format';

const DIFFICULTY: Record<number, string> = { 1: 'Базовый', 2: 'Средний', 3: 'Продвинутый' };

export function difficultyLabel(difficulty: number): string {
  return DIFFICULTY[difficulty] ?? String(difficulty);
}

const MODES: Record<string, string> = {
  campaign: 'Кампания',
  shift: 'Клиническая смена',
  detective: 'ЭКГ-детектив',
  free: 'Свободная практика',
  review: 'Работа над ошибками',
  exam: 'Экзамен',
  daily: 'Ежедневный набор',
  lesson: 'Урок',
  single: 'Отдельный случай',
};

export function modeLabel(mode: string): string {
  return MODES[mode] ?? mode;
}

const DATASETS: Record<string, string> = {
  'ptb-xl': 'PTB-XL',
  ludb: 'LUDB',
  chapman: 'Chapman-Shaoxing',
  'mit-bih-arrhythmia': 'MIT-BIH Arrhythmia',
  vfdb: 'VFDB',
  qtdb: 'QT Database',
  'ecg-fragment-dangerous-arrhythmia': 'ECG Fragment Database',
};

export function datasetLabel(datasetId: string): string {
  return DATASETS[datasetId] ?? datasetId;
}

const SECTIONS: Record<string, string> = {
  I: 'Нарушения ритма',
  II: 'АВ-проводимость',
  III: 'Комбинированные аритмии',
  IV: 'Изменения зубца P',
  V: 'Ось и амплитуда QRS',
  VI: 'Внутрижелудочковое проведение',
  VII: 'Гипертрофия желудочков',
  VIII: 'Инфаркт миокарда',
  IX: 'Сегмент ST, зубцы T и U, интервал QT',
  X: 'Прочие нарушения',
  EXT: 'Дополнительные темы',
  measurement: 'Измерения',
  'learn:L1-M1': 'Урок: электрофизиология',
  'learn:L1-M2': 'Урок: интервалы и QTc',
  'learn:L2-M1': 'Урок: алгоритм разбора',
  'learn:L2-M2': 'Урок: гипертрофии',
  'learn:L3-M1': 'Урок: предсердные ритмы',
  'learn:L3-M2': 'Урок: блокады и желудочковые аритмии',
  'learn:L4-M1': 'Урок: ишемия и инфаркт',
  'learn:L4-M2': 'Урок: ST-T и электролиты',
  'learn:L5-M1': 'Урок: сочетанные нарушения',
  'learn:L5-M2': 'Урок: неотложные состояния',
};

/** Name of a mastery key: a section of the classifier, measurements or a lesson. */
export function sectionLabel(key: string): string {
  return SECTIONS[key] ?? key;
}

const SOURCE_TYPES: Record<string, string> = {
  clinical_guideline: 'Клинические рекомендации',
  scientific_statement: 'Научное заявление',
  consensus_document: 'Консенсусный документ',
  journal_article: 'Статья',
  educational_web: 'Образовательный ресурс',
  dataset_documentation: 'Описание набора данных ЭКГ',
};

export function sourceTypeLabel(type: string): string {
  return SOURCE_TYPES[type] ?? type;
}

const UNITS: Record<string, string> = {
  ms: 'мс',
  mm: 'мм',
  mV: 'мВ',
  bpm: 'уд/мин',
  'mmol/L': 'ммоль/л',
};

const OPERATORS: Record<string, string> = { '>=': '≥', '<=': '≤', '>': '>', '<': '<', '=': '=' };

const amount = (value: number) => formatNumber(value, Number.isInteger(value) ? 0 : 1);

function withUnit(text: string, unit: string): string {
  if (unit === 'degrees') return `${text}°`;
  return UNITS[unit] ? `${text}\u00a0${UNITS[unit]}` : text;
}

const limitText = (operator: string, threshold: number, unit: string) =>
  withUnit(`${OPERATORS[operator] ?? operator}\u00a0${amount(threshold)}`, unit);

/** Threshold of a criterion in words of the interface: «60–100 уд/мин», «≥ 120 мс», «по форме зубцов». */
export function criterionCondition(criterion: Criterion): string {
  const { operator, threshold, threshold_high: high, unit } = criterion;
  if (operator === 'formula') return 'по формуле';
  if (typeof threshold !== 'number') return 'по форме и расположению зубцов';
  if (typeof high === 'number') return withUnit(`${amount(threshold)}–${amount(high)}`, unit);
  return limitText(operator === 'pattern' ? 'граница' : operator, threshold, unit);
}

const SEX: Record<string, string> = { male: 'мужчины', female: 'женщины' };

/** One source variant of a threshold: «> 440 мс, мужчины». */
export function variantCondition(variant: Record<string, unknown>): string {
  const parts: string[] = [];
  if (typeof variant.threshold === 'number')
    parts.push(limitText(String(variant.operator ?? ''), variant.threshold, String(variant.unit ?? '')));
  const sex = SEX[String(variant.sex ?? '')];
  if (sex) parts.push(sex);
  if (typeof variant.leads === 'string') parts.push(leadLabel(variant.leads));
  return parts.join(', ');
}

const LEADS: Record<string, string> = {
  'all leads': 'все отведения',
  'all leads / global': 'все отведения',
  'all other leads': 'остальные отведения',
  'other leads': 'остальные отведения',
  'lateral leads': 'боковые отведения',
  'contiguous leads': 'смежные отведения',
  'rhythm strip': 'полоса ритма',
};

export function leadLabel(lead: string): string {
  return LEADS[lead] ?? lead.replace('-', '–');
}

const AUTOMATABLE: Record<string, string> = {
  mathematical: 'рассчитывается',
  measurement_only: 'нужно измерить',
  not_automatable: 'оценивается глазом',
};

export function automatableLabel(value: string): string {
  return AUTOMATABLE[value] ?? value;
}

/** Page titles of some sites join their parts with a bullet: «Atrial Flutter • LITFL • ECG Library». */
export const sourceTitle = (title: string) => title.replaceAll(' • ', ', ');
