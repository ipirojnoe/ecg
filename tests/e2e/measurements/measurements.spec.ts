import { expect, test, type Page } from '@playwright/test';
import {
  clickCanvasLogical,
  formatMs,
  getEcgState,
  loadCase,
  loadManifest,
  loadRecord,
  openSheet,
  percentOf,
  plain,
  readSignalMv,
  readJson,
  selectLead,
  setScrubberTo,
  type CaseDoc,
  type EcgState,
  type ReferenceRecord,
  type ReferenceRecommended,
} from '../helpers';

interface MeasurementOutcome {
  tool: string;
  deltaMs?: number;
  deltaMv?: number;
  text: string;
}

async function waitForTwoClicks(page: Page, tool: string): Promise<EcgState> {
  await expect(page.getByTestId('measurement-result')).toBeVisible();
  await expect
    .poll(async () => {
      const st = await getEcgState(page, 'case-ecg');
      return st.caliper?.tool === tool && Boolean(st.caliper?.result);
    })
    .toBe(true);
  return getEcgState(page, 'case-ecg');
}

async function clickTool(page: Page, tool: string): Promise<void> {
  const btn = page.getByTestId(`tool-${tool}`);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
}

async function measureInterval(
  page: Page,
  tool: 'rr' | 'pr' | 'qrs' | 'qt',
  lead: string,
  startMs: number,
  endMs: number,
): Promise<MeasurementOutcome> {
  await selectLead(page, lead);
  let state = await getEcgState(page, 'case-ecg');
  const mid = (startMs + endMs) / 2;
  if (startMs < state.layout.viewStartMs || endMs > state.layout.viewEndMs) {
    await setScrubberTo(page, Math.max(0, mid - state.layout.viewDurationMs / 2));
    state = await getEcgState(page, 'case-ecg');
  }
  const cell = state.layout.cells.find((c) => c.lead === lead) ?? state.layout.cells[0];
  const x1 = cell.x + (startMs - cell.timeStartMs) * state.layout.pxPerMs;
  const x2 = cell.x + (endMs - cell.timeStartMs) * state.layout.pxPerMs;
  const y = cell.baselineY;
  await clickTool(page, tool);
  await clickCanvasLogical(page, 'case-ecg', state.layout, x1, y);
  await expect(page.getByText(/Выберите вторую точку/)).toBeVisible();
  await clickCanvasLogical(page, 'case-ecg', state.layout, x2, y);
  const finalState = await waitForTwoClicks(page, tool);
  const result = finalState.caliper!.result as MeasurementOutcome;
  const uiText = await page.getByTestId('measurement-result').textContent();
  expect(plain(uiText)).toContain(plain(result.text));
  return result;
}

async function measureAmplitude(
  page: Page,
  lead: string,
  sampleA: number,
  sampleB: number,
  record: ReturnType<typeof loadRecord>,
  timeA: number,
  timeB: number,
): Promise<MeasurementOutcome> {
  await selectLead(page, lead);
  let state = await getEcgState(page, 'case-ecg');
  const mid = (timeA + timeB) / 2;
  if (Math.min(timeA, timeB) < state.layout.viewStartMs || Math.max(timeA, timeB) > state.layout.viewEndMs) {
    await setScrubberTo(page, Math.max(0, mid - state.layout.viewDurationMs / 2));
    state = await getEcgState(page, 'case-ecg');
  }
  const cell = state.layout.cells.find((c) => c.lead === lead) ?? state.layout.cells[0];
  const leadIndex = record.leads.indexOf(lead);
  expect(leadIndex).toBeGreaterThanOrEqual(0);
  const mvA = readSignalMv(record, leadIndex, sampleA);
  const mvB = readSignalMv(record, leadIndex, sampleB);
  const xA = cell.x + (timeA - cell.timeStartMs) * state.layout.pxPerMs;
  const xB = cell.x + (timeB - cell.timeStartMs) * state.layout.pxPerMs;
  const offset = cell.displayOffsetMv ?? 0;
  const yA = cell.baselineY - (mvA - offset) * state.layout.pxPerMv;
  const yB = cell.baselineY - (mvB - offset) * state.layout.pxPerMv;
  await clickTool(page, 'amplitude');
  await clickCanvasLogical(page, 'case-ecg', state.layout, xA, yA);
  await clickCanvasLogical(page, 'case-ecg', state.layout, xB, yB);
  const finalState = await waitForTwoClicks(page, 'amplitude');
  return finalState.caliper!.result as MeasurementOutcome;
}

function intervalPlan(
  rec: ReferenceRecommended,
  fs: number,
  field: string,
): { start: number; end: number; expected: number } | null {
  const values = rec.values ?? {};
  const times = rec.times_ms ?? {};
  if (field === 'rr') {
    const expected = rec.rr_ms ?? values.rr_ms;
    if (expected === undefined) return null;
    if (rec.start_sample !== undefined && rec.end_sample !== undefined) {
      return { start: (rec.start_sample / fs) * 1000, end: (rec.end_sample / fs) * 1000, expected };
    }
    const start = times.r_peak;
    if (start === undefined || start === null) return null;
    return { start, end: start + expected, expected };
  }
  if (field === 'pr') {
    const a = times.p_onset;
    const b = times.qrs_onset;
    if (a === null || a === undefined || b === null || b === undefined || values.pr_ms === undefined)
      return null;
    return { start: a, end: b, expected: values.pr_ms };
  }
  if (field === 'qrs') {
    const a = times.qrs_onset;
    const b = times.qrs_offset;
    if (a === null || a === undefined || b === null || b === undefined || values.qrs_ms === undefined)
      return null;
    return { start: a, end: b, expected: values.qrs_ms };
  }
  if (field === 'qt') {
    const a = times.qrs_onset;
    const b = times.t_offset;
    if (a === null || a === undefined || b === null || b === undefined || values.qt_ms === undefined)
      return null;
    return { start: a, end: b, expected: values.qt_ms };
  }
  return null;
}

const referenceRecords = readJson<{ records: Record<string, ReferenceRecord> }>(
  'tests/reference/reference_measurements.json',
).records;
const availableIds = Object.keys(referenceRecords).filter((id) => referenceRecords[id].available);
// Reference records are opened through their published case, whether or not the stratified E2E manifest sampled them.
const caseByEcg = new Map(
  readJson<{ cases: { ecg_id: string; case_id: string }[] }>('public/data/cases/index.json').cases.map(
    (c) => [c.ecg_id, c.case_id],
  ),
);
function caseForEcg(ecgId: string): string {
  const caseId = caseByEcg.get(ecgId);
  expect(caseId, `published case for ${ecgId}`).toBeDefined();
  return caseId!;
}

test.describe('Clinical measurements — independent references and calipers', () => {
  test('reference manifest covers 52 real records; unavailable records are not fabricated', async () => {
    expect(availableIds).toHaveLength(52);
    const unavailable = Object.values(referenceRecords).filter((r) => !r.available);
    expect(unavailable).toHaveLength(123);
    for (const r of unavailable) {
      expect(r.recommended).toBeNull();
      expect(r.reason).toContain('No');
      expect(r.tolerance.interval_ms).toBe(20);
      expect(r.tolerance.amplitude_mv).toBe(0.06);
    }
  });

  for (const ecgId of availableIds) {
    test(`[measurement] ${ecgId}: browser calipers match independent reference tolerances`, async ({
      page,
    }) => {
      const ref = referenceRecords[ecgId];
      const rec = ref.recommended!;
      const record = loadRecord(ecgId);
      const caseId = caseForEcg(ecgId);
      await openSheet(page, caseId);
      const lead = rec.lead ?? record.leads[0];
      const toleranceMs = ref.tolerance.interval_ms;
      const toleranceMv = ref.tolerance.amplitude_mv;

      const measuredFields: string[] = [];
      for (const tool of ['rr', 'pr', 'qrs', 'qt'] as const) {
        const plan = intervalPlan(rec, record.sampling_frequency_hz, tool);
        if (!plan) continue;
        const result = await measureInterval(page, tool, lead, plan.start, plan.end);
        expect(result.tool).toBe(tool);
        expect(result.deltaMs, `${ecgId} ${tool} measured vs reference ${plan.expected}`).toBeDefined();
        expect(Math.abs(result.deltaMs! - plan.expected), `${ecgId} ${tool}`).toBeLessThanOrEqual(
          toleranceMs,
        );
        measuredFields.push(tool);
      }
      // Amplitude: independent raw ADC decode at annotated QRS onset and R peak.
      const samples = rec.samples ?? {};
      const times = rec.times_ms ?? {};
      if (
        samples.qrs_onset !== null &&
        samples.qrs_onset !== undefined &&
        samples.r_peak !== null &&
        samples.r_peak !== undefined &&
        times.qrs_onset !== null &&
        times.qrs_onset !== undefined &&
        times.r_peak !== null &&
        times.r_peak !== undefined &&
        rec.values?.r_amplitude_mv !== undefined
      ) {
        const result = await measureAmplitude(
          page,
          lead,
          samples.qrs_onset,
          samples.r_peak,
          record,
          times.qrs_onset,
          times.r_peak,
        );
        expect(result.deltaMv, `${ecgId} amplitude`).toBeDefined();
        // Independent reference stores signed R-peak-minus-onset vector difference; the
        // caliper amplitude tool reports magnitude, so compare absolute values.
        const expectedAmplitude = Math.abs(rec.values.r_amplitude_mv);
        expect(Math.abs(result.deltaMv! - expectedAmplitude), `${ecgId} amplitude`).toBeLessThanOrEqual(
          toleranceMv,
        );
        measuredFields.push('amplitude');
      }
      expect(measuredFields.length, `${ecgId} has at least one reference measurement`).toBeGreaterThan(0);
      // Measured fields match those declared available by the independent generator.
      if (rec.available_fields) {
        for (const f of measuredFields) {
          expect(rec.available_fields).toContain(f === 'amplitude' ? 'r_amplitude_mv' : `${f}_ms`);
        }
      } else {
        expect(measuredFields).toEqual(['rr']);
      }
    });
  }

  test('zoom/pan/gain invariance of physical measurements on real LUDB beat', async ({ page }) => {
    const ecgId = 'ludb-1';
    const ref = referenceRecords[ecgId];
    const rec = ref.recommended!;
    const record = loadRecord(ecgId);
    const caseId = caseForEcg(ecgId);
    const plan = intervalPlan(rec, record.sampling_frequency_hz, 'pr')!;
    await openSheet(page, caseId);
    const lead = rec.lead!;
    // Baseline at 25 mm/s, gain 10.
    const first = await measureInterval(page, 'pr', lead, plan.start, plan.end);
    expect(Math.abs(first.deltaMs! - plan.expected)).toBeLessThanOrEqual(ref.tolerance.interval_ms);
    // Gain change: horizontal interval remains identical.
    await page.getByTestId('gain-20').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).gainMmPerMv).toBe(20);
    const gainChanged = await measureInterval(page, 'pr', lead, plan.start, plan.end);
    expect(Math.abs(gainChanged.deltaMs! - first.deltaMs!)).toBeLessThan(1e-6);
    // Zoom in 1.5x and pan via scrubber; physical ms must remain invariant.
    await page.getByTestId('gain-10').click();
    await page.getByTestId('zoom-in').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeCloseTo(1.5, 5);
    let state = await getEcgState(page, 'case-ecg');
    const center = (plan.start + plan.end) / 2;
    await setScrubberTo(page, Math.max(0, center - state.layout.viewDurationMs / 2 + 250));
    state = await getEcgState(page, 'case-ecg');
    expect(state.layout.pxPerMs).toBeCloseTo(0.1 * 1.5, 6);
    const zoomed = await measureInterval(page, 'pr', lead, plan.start, plan.end);
    expect(Math.abs(zoomed.deltaMs! - plan.expected)).toBeLessThanOrEqual(ref.tolerance.interval_ms);
    expect(Math.abs(zoomed.deltaMs! - first.deltaMs!)).toBeLessThanOrEqual(3.5); // sub-pixel click rounding only
    // Amplitude invariance across gain at independent raw-decoded coordinates.
    const samples = rec.samples!;
    const times = rec.times_ms!;
    await page.getByTestId('zoom-fit').click();
    const amp10 = await measureAmplitude(
      page,
      lead,
      samples.qrs_onset!,
      samples.r_peak!,
      record,
      times.qrs_onset!,
      times.r_peak!,
    );
    expect(Math.abs(amp10.deltaMv! - Math.abs(rec.values!.r_amplitude_mv))).toBeLessThanOrEqual(
      ref.tolerance.amplitude_mv,
    );
    await page.getByTestId('gain-20').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).gainMmPerMv).toBe(20);
    const amp20 = await measureAmplitude(
      page,
      lead,
      samples.qrs_onset!,
      samples.r_peak!,
      record,
      times.qrs_onset!,
      times.r_peak!,
    );
    expect(Math.abs(amp20.deltaMv! - amp10.deltaMv!)).toBeLessThanOrEqual(0.06);
  });

  test('ruler, mixed-lead error, tool switching and clear measurement', async ({ page }) => {
    await openSheet(page, 'case-ludb-1');
    // A numeric task does not change the layout (T4.6): the lead is chosen by hand.
    let state = await getEcgState(page, 'case-ecg');
    expect(state.layout.mode).toBe('12-lead');
    state = await selectLead(page, 'ii');
    expect(state.layout.mode).toBe('single-lead');
    let cell = state.layout.cells[0];
    await clickTool(page, 'ruler');
    await clickCanvasLogical(page, 'case-ecg', state.layout, cell.x + 100, cell.baselineY);
    await clickCanvasLogical(page, 'case-ecg', state.layout, cell.x + 220, cell.baselineY - 20);
    state = await waitForTwoClicks(page, 'ruler');
    const ruler = state.caliper!.result as MeasurementOutcome;
    expect(plain(ruler.text)).toContain('Δt = 1 200 мс');
    expect(plain(ruler.text)).toContain('ΔU = 0,50 мВ');
    expect(ruler.deltaMs).toBeCloseTo(1200, 5);
    expect(ruler.deltaMv).toBeCloseTo(0.5, 5);
    // Clear button resets result.
    await page.getByTestId('clear-caliper').click();
    await expect(page.getByTestId('measurement-result')).toHaveCount(0);
    // Switch to all leads and measure amplitude across two different leads -> explicit error.
    await page.getByTestId('lead-select').selectOption('all');
    await page.waitForFunction(() => {
      const w = window as unknown as {
        __ECG_TEST_APIS__?: Record<string, { getState: () => { layout: { mode: string } } }>;
      };
      return w.__ECG_TEST_APIS__?.['case-ecg']?.getState().layout.mode === '12-lead';
    });
    state = await getEcgState(page, 'case-ecg');
    const leadII = state.layout.cells.find((c) => c.lead === 'ii')!;
    const leadV1 = state.layout.cells.find((c) => c.lead === 'v1')!;
    await clickTool(page, 'amplitude');
    await clickCanvasLogical(page, 'case-ecg', state.layout, leadII.x + 40, leadII.baselineY);
    await clickCanvasLogical(page, 'case-ecg', state.layout, leadV1.x + 40, leadV1.baselineY - 10);
    const mixed = await waitForTwoClicks(page, 'amplitude');
    expect(mixed.caliper!.result!.text).toContain('Ошибка: выберите две точки в одном отведении');
    await expect(page.getByTestId('measurement-result')).toContainText('Ошибка');
    // RR result reports derived heart rate formula.
    cell = leadII;
    await clickTool(page, 'rr');
    await clickCanvasLogical(page, 'case-ecg', state.layout, cell.x + 20, cell.baselineY);
    await clickCanvasLogical(
      page,
      'case-ecg',
      state.layout,
      cell.x + 20 + 800 * state.layout.pxPerMs,
      cell.baselineY,
    );
    const rrState = await waitForTwoClicks(page, 'rr');
    const rr = rrState.caliper!.result as MeasurementOutcome;
    expect(plain(rr.text)).toContain('RR = 800 мс');
    expect(plain(rr.text)).toContain('ЧСС 75,0 уд/мин');
  });

  test('numeric task scoring enforces tolerance boundaries (20 ms) and partial/incorrect feedback', async ({
    page,
  }) => {
    const caseId = 'case-ludb-1';
    const caseDoc = loadCase(caseId);
    const numericTask = caseDoc.tasks.find((t) => t.type === 'numeric')!;
    const answer = numericTask.answer!;
    expect(answer.tolerance).toBe(20);
    await openSheet(page, caseId);
    const input = page.getByTestId(`numeric-${numericTask.task_id}`);
    const resultBox = page.getByTestId(`result-task-${numericTask.task_id}`);
    const details = page.getByTestId(`review-measurement-${numericTask.task_id}`);
    // Upper tolerance boundary is inclusive and earns full task weight.
    await input.fill(String(answer.value + 20));
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    await expect(resultBox.getByTestId('result-task-score')).toContainText(
      `${numericTask.weight} из ${numericTask.weight}`,
    );
    await page.getByTestId('case-retry').click();
    await expect(page.getByTestId('results-screen')).toHaveCount(0);
    // 20.1 ms off (still integer input -> use +21) fails numeric task.
    await page.getByTestId(`numeric-${numericTask.task_id}`).fill(String(answer.value + 21));
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    await expect(resultBox.getByTestId('result-task-score')).toContainText(`0 из ${numericTask.weight}`);
    const review = plain(await details.textContent());
    expect(review).toContain(`Ваш ответ${formatMs(answer.value + 21)}`);
    expect(review).toContain(`Эталон${formatMs(answer.value)}`);
    expect(review).toContain('Допуск: ± 20 мс');
    expect(review).toContain('Разница: 21 мс');
  });

  test('case partial grading on multi-task and grouped real cases', async ({ page }) => {
    const cases = loadManifest()
      .selected.map((m) => loadCase(m.case_id))
      .filter((c: CaseDoc) => c.tasks.length >= 2);
    expect(cases.length).toBeGreaterThan(10);
    const caseDoc = cases.find((c) => c.tasks.some((t) => t.type === 'multi_select')) ?? cases[0];
    await openSheet(page, caseDoc.case_id);
    // Answer only the first task correctly; leave remaining tasks unanswered -> partial total.
    const first = caseDoc.tasks[0];
    if (first.type === 'multi_select') {
      for (const id of first.correct_ids ?? [])
        await page.getByTestId(`option-${first.task_id}-${id}`).check();
    } else if (first.type === 'grouped_select') {
      for (const g of first.groups ?? [])
        for (const id of g.correct_ids)
          await page.getByTestId(`option-${first.task_id}-${g.id}-${id}`).check();
    } else {
      await page.getByTestId(`numeric-${first.task_id}`).fill(String(first.answer!.value));
    }
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    const pct = percentOf(await page.getByTestId('result-percentage').textContent());
    expect(pct).toBeGreaterThan(0);
    expect(pct).toBeLessThan(100);
    await expect(page.getByTestId(`result-task-${first.task_id}`)).toHaveAttribute('data-status', 'correct');
    for (const { task_id: taskId } of caseDoc.tasks.slice(1))
      await expect(page.getByTestId(`result-task-${taskId}`)).toHaveAttribute('data-status', 'incorrect');
    await expect(page.getByTestId('review-summary')).toContainText('Верных заданий: 1');
  });
});
