import {
  formatMmPerMv,
  formatMmPerSec,
  formatMs,
  formatMv,
  formatNumber,
  formatBpm,
  formatSeconds,
  formatZoom,
} from '../format';

const LAYOUTS: Record<string, string> = {
  '12-lead': '12 отведений',
  'two-lead-all': 'Все отведения',
  'single-lead': 'Одно отведение',
};

export const ecg = {
  loadingSignal: 'Загрузка сигнала ЭКГ',
  signalError: 'Не удалось загрузить сигнал ЭКГ. Проверьте соединение и нажмите «Повторить».',
  toolbar: 'Управление просмотром ЭКГ',
  viewGroup: 'Вид',
  moreGroup: 'Ещё',
  layout: 'Раскладка',
  layout12: '12 отведений',
  layoutSingle: 'Одно отведение',
  lead: 'Отведение',
  allLeads: 'Все отведения',
  /** Shown instead of «col 1» when the source does not say which lead its signal is. */
  unnamedLead: 'Отведение не указано',
  speed: 'Скорость',
  gain: 'Усиление',
  zoom: 'Масштаб',
  zoomIn: 'Увеличить масштаб',
  zoomOut: 'Уменьшить масштаб',
  zoomFit: 'Вся запись',
  fitWidth: 'По ширине',
  fullscreen: 'На весь экран',
  exitFullscreen: 'Свернуть',
  pan: 'Сдвиг по времени',
  panLeft: 'Сдвинуть назад',
  panRight: 'Сдвинуть вперёд',
  annotations: 'Разметка',
  tools: 'Измерения',
  toolNames: {
    pan: 'Сдвиг',
    rr: 'RR',
    pr: 'PQ (PR)',
    qrs: 'QRS',
    qt: 'QT',
    amplitude: 'Амплитуда',
    ruler: 'Линейка',
    marker: 'Метка',
  },
  clearCaliper: 'Сбросить измерение',
  position: (ms: number) => `Начало окна: ${formatSeconds(ms / 1000)}`,
  positionLabel: 'Начало окна по времени',
  canvas: (leads: number, seconds: number) =>
    `ЭКГ: отведений ${leads}, длительность ${formatSeconds(seconds)}`,
  status: (view: {
    mode: string;
    lead: string | null;
    speed: number;
    gain: number;
    zoom: number;
    startMs: number;
    endMs: number;
  }) =>
    [
      view.lead ?? LAYOUTS[view.mode] ?? view.mode,
      formatMmPerSec(view.speed),
      formatMmPerMv(view.gain),
      `масштаб ${formatZoom(view.zoom)}`,
      `окно ${formatNumber(view.startMs / 1000, 2)}–${formatSeconds(view.endMs / 1000, 2)}`,
    ].join(', '),
  legend: (speed: number, gain: number) =>
    `${formatMmPerSec(speed)} и ${formatMmPerMv(gain)}: 1 мм = ${formatMs(1000 / speed)} и ${formatMv(1 / gain)}.`,
  calibrated:
    'Размер сетки откалиброван для этого экрана. После смены масштаба браузера проверьте его линейкой.',
  notPhysical: 'Миллиметры на экране условные: запись увеличена или уменьшена.',
  notCalibrated: 'Миллиметры на экране условные: калибровка не выполнена.',
  calibrate: 'Откалибровать экран',
  caliperHint: 'Выберите две точки на записи мышью, касанием или с клавиатуры.',
  recommendedLead: (lead: string) =>
    `Для измерения рекомендуется отведение ${lead}, на записи оно выделено рамкой.`,
  // Heard from a screen reader
  cursorAt: (lead: string, ms: number) => `Отведение ${lead}, ${formatSeconds(ms / 1000, 2)}`,
  pointAt: (lead: string, ms: number) => `Первая точка: отведение ${lead}, ${formatSeconds(ms / 1000, 2)}`,
  description: (view: {
    leads: string;
    speed: number;
    gain: number;
    tool: string;
    measurement: string | null;
  }) =>
    [
      `Отведения: ${view.leads}.`,
      `Скорость ${formatMmPerSec(view.speed)}, усиление ${formatMmPerMv(view.gain)}.`,
      `Инструмент: ${view.tool}.`,
      view.measurement ? `Последнее измерение: ${view.measurement}.` : 'Измерений нет.',
      'Справка по клавишам: вопросительный знак.',
    ].join(' '),
  help: 'Клавиши',
  helpTitle: 'Управление с клавиатуры',
  helpIntro: 'Клавиши работают, когда выделена сама запись: нажмите на неё или дойдите клавишей Tab.',
  helpKeys: [
    { keys: ['left', 'right'], action: 'Измерение: курсор на 1 мм. Сдвиг: окно на 1 с' },
    { held: 'Shift', keys: ['left', 'right'], action: 'Измерение: курсор на 5 мм. Сдвиг: окно на 5 с' },
    { keys: ['up', 'down'], action: 'Предыдущее или следующее отведение' },
    { keys: ['Enter', 'Пробел'], action: 'Поставить точку' },
    { keys: ['Esc'], action: 'Сбросить измерение' },
    { keys: ['+', '−'], action: 'Масштаб' },
    { keys: ['?'], action: 'Показать или скрыть эту справку' },
  ] as { held?: string; keys: string[]; action: string }[],
  arrowKeys: {
    left: 'стрелка влево',
    right: 'стрелка вправо',
    up: 'стрелка вверх',
    down: 'стрелка вниз',
  },
  secondPoint: 'Выберите вторую точку',
  loadingAnnotations: 'Загрузка разметки',
  annotationsError: 'Не удалось загрузить разметку.',
  annotationsNone: 'Для этой записи нет ручной разметки.',
  markers: (count: number) => `Метки (${count})`,
  clearMarkers: 'Удалить все',
  marker: (index: number, lead: string, timeMs: number, mv: number) =>
    `Метка ${index}: ${lead}, ${formatMs(timeMs)}, ${formatMv(mv)}`,
  deleteMarker: 'Удалить',
  deleteMarkerLabel: (index: number) => `Удалить метку ${index}`,
  // Text on the canvas
  canvasHeader: (speed: number, gain: number, zoom: number) =>
    `Скорость ${formatMmPerSec(speed)}, усиление ${formatMmPerMv(gain)}, масштаб ${formatZoom(zoom)}`,
  canvasHeaderShort: (speed: number, gain: number, zoom: number) =>
    `${formatMmPerSec(speed)}, ${formatMmPerMv(gain)}, ${formatZoom(zoom)}`,
  pulseHeight: formatNumber(1) + '\u00a0мВ',
  pulseWidth: formatSeconds(0.2),
  rhythmStrip: (lead: string) => `${lead} (полоса ритма)`,
  // Measurement results
  sameLeadError: 'Ошибка: выберите две точки в одном отведении',
  amplitudeResult: (mv: number) => `ΔU = ${formatMv(mv)}`,
  rulerResult: (ms: number, mv: number) => `Δt = ${formatMs(ms)}, ΔU = ${formatMv(mv)}`,
  rrResult: (ms: number, bpm: number) => `RR = ${formatMs(ms)} (ЧСС ${formatBpm(bpm, 1)})`,
  intervalResult: (name: string, ms: number) => `${name} = ${formatMs(ms)}`,
} as const;
