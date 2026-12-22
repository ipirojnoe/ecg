import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

export const ROOT = process.cwd();

type Rgb = readonly [number, number, number];
/** Colours of the canvas, written out on purpose: the checks must not follow a change of the palette. */
export const TRACE_RGB: Record<'light' | 'dark', Rgb> = { light: [20, 24, 27], dark: [94, 234, 212] };
export const PAPER_RGB: Record<'light' | 'dark', Rgb> = { light: [255, 253, 251], dark: [20, 25, 28] };

/** Text of an element with every kind of space shown as a plain one (numbers use no-break spaces). */
export const plain = (text: string | null): string => (text ?? '').replace(/\s/g, ' ');

/** «33,3%» → 33.3 */
export const percentOf = (text: string | null): number =>
  Number((text ?? '').replace('%', '').replace(',', '.'));

/** «1234.5» as the interface writes it: decimal comma, plain spaces between thousands. */
export const ruNumber = (value: number, digits = 0): string =>
  value
    .toFixed(digits)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(,|$))/g, ' ');

export interface ManifestRecord {
  ecg_id: string;
  case_id: string;
  dataset_id: string;
  dataset_version: string;
  duration_seconds: number;
  sampling_frequency_hz: number;
  n_leads: number;
  n_samples: number;
  lead_layout: string;
  has_annotations: boolean;
  has_measurements: boolean;
  annotation_types: string[];
  diagnosis_ids: string[];
  task_types: string[];
  sections: string[];
  selection_reasons: string[];
}

export interface ManifestDoc {
  manifest_version: string;
  seed: string;
  total_unique_ecgs: number;
  sample_count: number;
  selected: ManifestRecord[];
  constraints: Record<string, boolean>;
}

export interface PlotCell {
  id: string;
  lead: string;
  leadIndex: number;
  displayLabel: string;
  x: number;
  y: number;
  width: number;
  height: number;
  baselineY: number;
  timeStartMs: number;
  timeEndMs: number;
  row: number;
  kind: 'lead' | 'rhythm';
  displayOffsetMv: number;
}

export interface EcgLayout {
  mode: string;
  width: number;
  height: number;
  plotX: number;
  plotY: number;
  plotWidth: number;
  pxPerMs: number;
  pxPerMv: number;
  viewStartMs: number;
  viewDurationMs: number;
  viewEndMs: number;
  cells: PlotCell[];
  leadsDisplayed: string[];
  selectedLead: string;
  calibration: { x: number; baselineY: number; width: number; height: number; fits: boolean };
}

export interface EcgSummary {
  leadsDrawn: string[];
  signalPointsDrawn: number;
  annotationMarkersDrawn: number;
  rhythmSegmentsDrawn: number;
  markersDrawn: number;
  calibrationPulseDrawn: boolean;
  cellsDrawn: number;
}

export interface EcgState {
  layout: EcgLayout;
  signalLoaded: boolean;
  loading: boolean;
  error: string | null;
  summary: EcgSummary | null;
  markers: {
    id: string;
    lead: string;
    timeMs: number;
    voltageMv: number;
    cellId?: string;
    leadIndex?: number;
  }[];
  caliper: {
    tool: string;
    points: unknown[];
    result: { tool: string; text: string; deltaMs?: number; deltaMv?: number } | null;
  } | null;
  speedMmPerSec: number;
  gainMmPerMv: number;
  zoom: number;
  gridPxPerMm: number;
  selectedLead: string;
  showAnnotations: boolean;
  annotationsAvailable: boolean;
  themeName: 'light' | 'dark';
  dpr: number;
  canvasWidth: number;
  canvasHeight: number;
  viewStartMs: number;
}

export interface RecordDoc {
  ecg_id: string;
  dataset_id: string;
  duration_seconds: number;
  sampling_frequency_hz: number;
  n_leads: number;
  n_samples: number;
  leads: string[];
  signal: { file: string; format: string };
  calibration: { baseline: number[]; gain_per_mv: number[] };
  prepared_signal_sha256: string;
  license: string;
  dataset_doi: string;
  source_url: string;
}

export interface CaseTask {
  task_id: string;
  type: 'multi_select' | 'grouped_select' | 'numeric';
  weight: number;
  prompt: string;
  explanation: string;
  criteria_ids: string[];
  claim_ids: string[];
  correct_ids?: string[];
  options?: { id: string; label: string }[];
  groups?: {
    id: string;
    label: string;
    prompt: string;
    correct_ids: string[];
    options: { id: string; label: string }[];
  }[];
  answer?: { value: number; unit: string; tolerance: number };
  scoring?: { wrong_penalty?: boolean };
}

export interface CaseDoc {
  case_id: string;
  ecg_id: string;
  dataset_id: string;
  dataset_version: string;
  title: string;
  difficulty: number;
  tasks: CaseTask[];
  claim_ids: string[];
  criteria_ids: string[];
  normalized_diagnoses: { taxonomy_id: string; name_ru: string; source_label: string }[];
  raw_labels: unknown;
  patient_context: { age: string | number | null; sex: string | null; note: string };
  ecg_summary: { duration_seconds: number; n_leads: number; sampling_frequency_hz: number; leads: string[] };
  provenance: Record<string, unknown>;
  protocol: {
    steps: {
      step_id: string;
      fields: {
        field_id: string;
        graded: boolean;
        input: 'select' | 'number' | 'text' | 'task';
        reference?: { correct_ids?: string[]; value?: number; unit?: string; tolerance?: number };
      }[];
    }[];
  };
  clinical_context: { age_display: string; sex_display: string; note: string };
  disclaimer: string;
  source_labels_note: string;
  limitations: string[];
  passing_score: number;
}

export interface ReferenceRecommended {
  available_fields?: string[];
  beat_index?: number;
  lead?: string;
  samples?: Record<string, number | null>;
  times_ms?: Record<string, number | null>;
  values?: Record<string, number>;
  start_sample?: number;
  end_sample?: number;
  rr_ms?: number;
  hr_bpm?: number;
  start_symbol?: string;
  end_symbol?: string;
  [key: string]: unknown;
}

export interface ReferenceRecord {
  available: boolean;
  dataset_id: string;
  recommended: ReferenceRecommended | null;
  reason?: string | null;
  limitations?: string[];
  tolerance: { interval_ms: number; amplitude_mv: number; justification: string };
}

export function readJson<T>(relPath: string): T {
  return JSON.parse(readFileSync(join(ROOT, relPath), 'utf8')) as T;
}

export function loadManifest(): ManifestDoc {
  return readJson<ManifestDoc>('tests/fixtures/ecg_e2e_manifest.json');
}

export function loadCase(caseId: string): CaseDoc {
  return readJson<CaseDoc>(`public/data/cases/${caseId}.json`);
}

export function loadRecord(ecgId: string): RecordDoc {
  return readJson<RecordDoc>(`public/data/ecg/records/${ecgId}.json`);
}

export function loadReference(ecgId: string): ReferenceRecord | null {
  const doc = readJson<{ records: Record<string, ReferenceRecord> }>(
    'tests/reference/reference_measurements.json',
  );
  return doc.records[ecgId] ?? null;
}

export function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  return errors;
}

export async function waitForEcg(page: Page, testId = 'case-ecg'): Promise<EcgState> {
  await page.locator(`[data-testid="${testId}-wrapper"]`).waitFor({ state: 'visible' });
  await page.waitForFunction(
    (id) => {
      const w = window as unknown as {
        __ECG_TEST_APIS__?: Record<string, { getState: () => { signalLoaded: boolean; loading: boolean } }>;
      };
      const api = w.__ECG_TEST_APIS__?.[id];
      const wrapper = document.querySelector(`[data-testid="${id}-wrapper"]`);
      if (!api || wrapper?.getAttribute('data-loaded') !== 'true') return false;
      const st = api.getState();
      return st.signalLoaded && !st.loading;
    },
    testId,
    { timeout: 25_000 },
  );
  // Wait one animation frame so latest draw state/caliper summary is committed.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  return getEcgState(page, testId);
}

export async function getEcgState(page: Page, testId = 'case-ecg'): Promise<EcgState> {
  const state = await page.evaluate((id) => {
    const w = window as unknown as { __ECG_TEST_APIS__?: Record<string, { getState: () => unknown }> };
    return w.__ECG_TEST_APIS__?.[id]?.getState() ?? null;
  }, testId);
  expect(state, `ECG test API state for ${testId}`).not.toBeNull();
  return state as EcgState;
}

export async function openCase(page: Page, caseId: string, mode = 'free'): Promise<void> {
  await page.goto(`./#/case/${caseId}?mode=${mode}`);
  await page.getByTestId('page-case').waitFor({ state: 'visible' });
  await waitForEcg(page, 'case-ecg');
}

/** Switches «По ширине» off: the sheet has its full size, 0,1 px per ms, and one pixel is 10 ms. */
export async function showFullSheet(page: Page, testId = 'case-ecg'): Promise<EcgState> {
  const fit = page.getByTestId(`${testId}-wrapper`).getByTestId('ecg-fit-mode');
  if ((await fit.getAttribute('aria-pressed')) === 'true') await fit.click();
  await expect(fit).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await getEcgState(page, testId)).layout.pxPerMs).toBeCloseTo(0.1, 6);
  return getEcgState(page, testId);
}

/** A case with the sheet in its full size, for the checks that need exact points on the canvas. */
export async function openSheet(page: Page, caseId: string): Promise<EcgState> {
  await openCase(page, caseId);
  return showFullSheet(page);
}

/** Only the tasks of the case, without the fields of the protocol. */
export async function chooseQuickMode(page: Page): Promise<void> {
  await page.getByTestId('protocol-mode-quick').click();
  await expect(page.getByTestId('protocol-mode-quick')).toHaveAttribute('aria-checked', 'true');
}

export async function clickCanvasLogical(
  page: Page,
  testId: string,
  layout: { width: number; height: number },
  x: number,
  y: number,
): Promise<void> {
  const canvas = page.getByTestId(testId);
  await canvas.scrollIntoViewIfNeeded();
  // The canvas can be wider than its scroll container on narrower workbench
  // columns; bring the target logical x into the visible scroll viewport before clicking.
  await canvas.evaluate(
    (el, args) => {
      const scroller = el.closest('[data-testid="ecg-scroll"]') as HTMLElement | null;
      if (!scroller) return;
      const rect = el.getBoundingClientRect();
      const srect = scroller.getBoundingClientRect();
      const cssX = (args.x / args.width) * rect.width;
      const offsetLeft = rect.left - srect.left + scroller.scrollLeft;
      const desired = offsetLeft + cssX - scroller.clientWidth / 2;
      scroller.scrollLeft = Math.max(0, Math.min(scroller.scrollWidth - scroller.clientWidth, desired));
    },
    { x, width: layout.width },
  );
  const box = await canvas.boundingBox();
  expect(box, `canvas bounding box for ${testId}`).not.toBeNull();
  const bx = box!;
  const clientX = bx.x + (x / layout.width) * bx.width;
  const clientY = bx.y + (y / layout.height) * bx.height;
  await page.mouse.click(clientX, clientY);
}

export async function canvasDataUrl(page: Page, testId: string): Promise<string> {
  return page.evaluate((id) => {
    const c = document.querySelector(`canvas[data-testid="${id}"]`) as HTMLCanvasElement | null;
    return c ? c.toDataURL('image/png') : '';
  }, testId);
}

export function readSignalMv(record: RecordDoc, leadIndex: number, sampleIndex: number): number {
  const buf = readFileSync(join(ROOT, 'public', 'data', 'ecg', record.signal.file));
  const offset = (sampleIndex * record.n_leads + leadIndex) * 2;
  const raw = buf.readInt16LE(offset);
  return (raw - record.calibration.baseline[leadIndex]) / record.calibration.gain_per_mv[leadIndex];
}

export async function setScrubberTo(page: Page, ms: number): Promise<void> {
  const scrubber = page.getByTestId('time-scrubber');
  await scrubber.evaluate((el, value) => {
    const input = el as HTMLInputElement;
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, ms);
  await page.waitForTimeout(50);
}

export async function selectLead(page: Page, lead: string): Promise<EcgState> {
  await page.getByTestId('lead-select').selectOption(lead);
  await page.waitForFunction((l) => {
    const w = window as unknown as {
      __ECG_TEST_APIS__?: Record<string, { getState: () => { selectedLead: string } }>;
    };
    return w.__ECG_TEST_APIS__?.['case-ecg']?.getState().selectedLead === l;
  }, lead);
  return getEcgState(page, 'case-ecg');
}

export async function answerAllTasksCorrect(page: Page, caseDoc: CaseDoc): Promise<void> {
  for (const task of caseDoc.tasks) {
    if (task.type === 'multi_select') {
      for (const id of task.correct_ids ?? []) {
        await page.getByTestId(`option-${task.task_id}-${id}`).check();
      }
    } else if (task.type === 'grouped_select') {
      for (const group of task.groups ?? []) {
        for (const id of group.correct_ids) {
          await page.getByTestId(`option-${task.task_id}-${group.id}-${id}`).check();
        }
      }
    } else if (task.type === 'numeric') {
      await page.getByTestId(`numeric-${task.task_id}`).fill(String(task.answer!.value));
    }
  }
}

/** Graded fields of the protocol that have their own input, with the shift given to every number. */
export async function answerProtocol(page: Page, { protocol }: CaseDoc, shift = 0): Promise<number> {
  let answered = 0;
  for (const field of protocol.steps.flatMap((step) => step.fields)) {
    if (!field.graded || field.input === 'task') continue;
    const control = page.getByTestId(`protocol-field-${field.field_id}`);
    if (field.input === 'select') await control.selectOption(field.reference!.correct_ids![0]);
    else await control.fill(String(field.reference!.value! + shift));
    answered += 1;
  }
  return answered;
}

/** Number with its unit as the review shows it: «162,5 мс». */
export const formatMs = (value: number): string => `${ruNumber(value, Number.isInteger(value) ? 0 : 1)} мс`;
