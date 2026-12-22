import { expect, test, type Page } from '@playwright/test';
import {
  answerAllTasksCorrect,
  answerProtocol,
  attachErrorCollector,
  getEcgState,
  loadCase,
  loadManifest,
  loadRecord,
  loadReference,
  percentOf,
  plain,
  readSignalMv,
  ruNumber,
  TRACE_RGB,
  showFullSheet,
  waitForEcg,
  type CaseDoc,
  type EcgState,
  type ManifestRecord,
} from '../helpers';

const manifest = loadManifest();

/** Trace pixels in every cell; `from`/`to` take a part of its width (0.96–1: the strip at its right edge). */
async function signalPixelsPerCell(page: Page, state: EcgState, from = 0, to = 1): Promise<number[]> {
  return page.evaluate(
    ({ cells, target, width, from, to }) => {
      const canvas = document.querySelector('canvas[data-testid="case-ecg"]') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const ratio = canvas.width / width;
      return cells.map((cell) => {
        let count = 0;
        const x0 = Math.max(0, Math.floor((cell.x + cell.width * from) * ratio));
        const y0 = Math.max(0, Math.floor(cell.y * ratio));
        const x1 = Math.min(canvas.width, Math.ceil((cell.x + cell.width * to) * ratio));
        const y1 = Math.min(canvas.height, Math.ceil((cell.y + cell.height) * ratio));
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const i = (y * canvas.width + x) * 4;
            if (
              Math.hypot(img.data[i] - target[0], img.data[i + 1] - target[1], img.data[i + 2] - target[2]) <
              90
            )
              count++;
          }
        }
        return count;
      });
    },
    { cells: state.layout.cells, target: TRACE_RGB[state.themeName], width: state.layout.width, from, to },
  );
}

/** Part of a cell's width at its right edge that must hold the trace. */
const EDGE_SHARE = 0.96;

/** Some sample of the cell's right-edge strip is inside its row, so the trace there is drawn and not clipped. */
function edgeSamplesInRow(
  record: ReturnType<typeof loadRecord>,
  state: EcgState,
  cell: EcgState['layout']['cells'][number],
): boolean {
  const leadIdx = cell.leadIndex;
  const fs = record.sampling_frequency_hz;
  const fromMs = cell.timeStartMs + EDGE_SHARE * (cell.timeEndMs - cell.timeStartMs);
  const first = Math.max(0, Math.floor((fromMs / 1000) * fs));
  const last = Math.min(record.n_samples - 1, Math.ceil((cell.timeEndMs / 1000) * fs));
  for (let sample = first; sample <= last; sample++) {
    const mv = readSignalMv(record, leadIdx, sample);
    const y = cell.baselineY - (mv - (cell.displayOffsetMv ?? 0)) * state.layout.pxPerMv;
    if (y > cell.y + 2 && y < cell.y + cell.height - 2) return true;
  }
  return false;
}

async function pixelNear(page: Page, xCss: number, yCss: number, state: EcgState): Promise<boolean> {
  return page.evaluate(
    ({ x, y, target, width }) => {
      const canvas = document.querySelector('canvas[data-testid="case-ecg"]') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      const ratio = canvas.width / width;
      const cx = Math.round(x * ratio);
      const cy = Math.round(y * ratio);
      const x0 = Math.max(0, cx - 3);
      const y0 = Math.max(0, cy - 3);
      const w = Math.min(canvas.width - x0, 7);
      const h = Math.min(canvas.height - y0, 7);
      const img = ctx.getImageData(x0, y0, w, h);
      for (let i = 0; i < img.data.length; i += 4) {
        if (
          Math.hypot(img.data[i] - target[0], img.data[i + 1] - target[1], img.data[i + 2] - target[2]) < 110
        )
          return true;
      }
      return false;
    },
    { x: xCss, y: yCss, target: TRACE_RGB[state.themeName], width: state.layout.width },
  );
}

async function independentSamplePointCheck(
  page: Page,
  item: ManifestRecord,
  state: EcgState,
): Promise<boolean> {
  // For non-decimated (full polyline) views verify a specific independently computed raw-ADC sample maps to signal ink.
  const record = loadRecord(item.ecg_id);
  const cell = state.layout.cells[0];
  const leadIdx = record.leads.indexOf(cell.lead);
  if (leadIdx < 0) return false;
  const visibleSamples = ((cell.timeEndMs - cell.timeStartMs) / 1000) * record.sampling_frequency_hz;
  if (visibleSamples > 20_000) return true; // decimated envelope overview: region checks cover it
  const cellMidY = cell.y + cell.height / 2;
  for (const frac of [0.2, 0.35, 0.5, 0.65, 0.8]) {
    const timeMs = cell.timeStartMs + frac * (cell.timeEndMs - cell.timeStartMs);
    const sampleIdx = Math.round((timeMs / 1000) * record.sampling_frequency_hz);
    if (sampleIdx < 0 || sampleIdx >= record.n_samples) continue;
    const mv = readSignalMv(record, leadIdx, sampleIdx);
    const y = cell.baselineY - (mv - (cell.displayOffsetMv ?? 0)) * state.layout.pxPerMv;
    if (Math.abs(y - cellMidY) > cell.height / 2 - 4) continue;
    const x = cell.x + (timeMs - cell.timeStartMs) * state.layout.pxPerMs;
    if (await pixelNear(page, x, y, state)) return true;
  }
  return false;
}

function canPartiallyScore(caseDoc: CaseDoc): boolean {
  if (caseDoc.tasks.length >= 2) return true;
  const task = caseDoc.tasks[0];
  if (task.type === 'multi_select') return (task.correct_ids?.length ?? 0) > 1;
  if (task.type === 'grouped_select') {
    const groups = task.groups ?? [];
    if (groups.length > 1) return true;
    return groups.length === 1 && groups[0].correct_ids.length > 1;
  }
  return false;
}

async function answerPartial(page: Page, caseDoc: CaseDoc): Promise<void> {
  if (caseDoc.tasks.length >= 2) {
    const task = caseDoc.tasks[0];
    if (task.type === 'multi_select') {
      for (const id of task.correct_ids ?? []) await page.getByTestId(`option-${task.task_id}-${id}`).check();
    } else if (task.type === 'grouped_select') {
      for (const g of task.groups ?? []) {
        for (const id of g.correct_ids)
          await page.getByTestId(`option-${task.task_id}-${g.id}-${id}`).check();
      }
    } else {
      await page.getByTestId(`numeric-${task.task_id}`).fill(String(task.answer!.value));
    }
    return;
  }
  const task = caseDoc.tasks[0];
  if (task.type === 'multi_select') {
    await page.getByTestId(`option-${task.task_id}-${task.correct_ids![0]}`).check();
  } else if (task.type === 'grouped_select') {
    const groups = task.groups ?? [];
    if (groups.length > 1) {
      const g = groups[0];
      for (const id of g.correct_ids) await page.getByTestId(`option-${task.task_id}-${g.id}-${id}`).check();
    } else {
      const g = groups[0];
      await page.getByTestId(`option-${task.task_id}-${g.id}-${g.correct_ids[0]}`).check();
    }
  }
}

test.describe('Stratified real ECG E2E manifest — representative ≥20% gate', () => {
  test('manifest metadata, constraints and seed are versioned and valid', () => {
    expect(manifest.sample_count).toBe(105);
    expect(manifest.total_unique_ecgs).toBe(175);
    expect(manifest.seed).toBe('ecg-e2e-manifest-v1');
    expect(manifest.manifest_version).toBe('1.0.0');
    expect(Object.values(manifest.constraints).every(Boolean)).toBe(true);
    expect(manifest.constraints.rare_diagnoses_all_records_included).toBe(true);
    // One entry per sampled ECG: no duplicates.
    expect(manifest.selected).toHaveLength(105);
    expect(new Set(manifest.selected.map((r) => r.ecg_id)).size).toBe(105);
  });

  for (const item of manifest.selected) {
    test(`real clinical ECG ${item.ecg_id} [ecg:${item.ecg_id}]`, async ({ page }) => {
      const errors = attachErrorCollector(page);
      const caseDoc = loadCase(item.case_id);
      const record = loadRecord(item.ecg_id);
      const ref = loadReference(item.ecg_id);
      expect(caseDoc.ecg_id).toBe(item.ecg_id);
      expect(record.ecg_id).toBe(item.ecg_id);
      expect(item.has_measurements).toBe(Boolean(ref?.available));

      await page.goto(`./#/case/${item.case_id}?mode=free`);
      await page.getByTestId('page-case').waitFor({ state: 'visible' });
      await waitForEcg(page, 'case-ecg');
      let state = await showFullSheet(page);
      expect(state.error).toBeNull();
      expect(state.signalLoaded).toBe(true);
      // Some cases focus a single lead initially (numeric measurement tasks); switch to all leads
      // to verify full 12-lead / 2-channel layout, calibration and cell-level pixel placement.
      if (state.selectedLead !== 'all') {
        await page.getByTestId('lead-select').selectOption('all');
        await page.waitForFunction(
          (expectedMode) => {
            const w = window as unknown as {
              __ECG_TEST_APIS__?: Record<string, { getState: () => { layout: { mode: string } } }>;
            };
            return w.__ECG_TEST_APIS__?.['case-ecg']?.getState().layout.mode === expectedMode;
          },
          record.n_leads === 12 ? '12-lead' : 'two-lead-all',
        );
        state = await getEcgState(page, 'case-ecg');
      }
      await expect(page.getByTestId('case-ecg-wrapper')).toHaveAttribute('data-ecg-id', item.ecg_id);
      await expect(page.getByTestId('case-ecg-wrapper')).toHaveAttribute('data-loaded', 'true');
      await expect(page.getByRole('heading', { level: 1 })).toContainText(caseDoc.title);

      // Real record metadata: leads, layout, calibration pulse, canvas dimensions.
      const expectedCells = record.n_leads === 12 ? 13 : record.n_leads;
      expect(state.layout.cells).toHaveLength(expectedCells);
      if (record.n_leads === 12) expect(state.layout.mode).toBe('12-lead');
      else expect(state.layout.mode).toBe('two-lead-all');
      const displayedLeads = new Set(state.summary?.leadsDrawn.map((l) => l.toLowerCase()));
      for (const lead of record.leads) expect(displayedLeads.has(lead.toLowerCase())).toBe(true);
      expect(state.summary?.calibrationPulseDrawn).toBe(true);
      expect(state.summary?.signalPointsDrawn).toBeGreaterThan(50);
      expect(state.canvasWidth).toBeGreaterThan(900);
      expect(state.canvasHeight).toBeGreaterThan(150);
      expect(state.layout.pxPerMs).toBeCloseTo(0.1, 6);
      expect(state.layout.pxPerMv).toBeCloseTo(40, 6);
      expect(state.layout.viewDurationMs).toBeLessThanOrEqual(10_001);
      if (record.duration_seconds > 10.5) {
        await expect(page.getByTestId('time-scrubber')).toBeVisible();
      }

      // Source/provenance/license/limitations are visible and derived from dataset metadata.
      await page.getByRole('button', { name: 'Происхождение записи' }).click();
      const workspaceText = plain(await page.getByTestId('case-workstation').textContent());
      const seconds = Number(caseDoc.ecg_summary.duration_seconds);
      expect(workspaceText).toContain(caseDoc.dataset_id);
      expect(workspaceText).toContain(`${ruNumber(caseDoc.ecg_summary.sampling_frequency_hz)} Гц`);
      expect(workspaceText).toContain(`${ruNumber(seconds, Number.isInteger(seconds) ? 0 : 1)} с`);
      expect(workspaceText).toContain(String(caseDoc.provenance.dataset_doi));
      expect(workspaceText).toContain(String(caseDoc.provenance.license));
      expect(workspaceText).toContain(String(caseDoc.provenance.prepared_signal_sha256));
      expect(workspaceText).toContain(caseDoc.disclaimer);
      expect(workspaceText).toContain(caseDoc.clinical_context.note);
      expect(workspaceText).toContain(caseDoc.clinical_context.age_display);
      expect(workspaceText).toContain(caseDoc.clinical_context.sex_display);
      expect(
        caseDoc.patient_context.age === null ||
          typeof caseDoc.patient_context.age === 'number' ||
          typeof caseDoc.patient_context.age === 'string',
      ).toBe(true);
      expect(
        Object.keys(caseDoc.patient_context).every((k) => ['age', 'sex', 'note', 'patient_id'].includes(k)),
      ).toBe(true);
      await expect(page.getByTestId('case-provenance').locator('a[target="_blank"]')).toHaveAttribute(
        'href',
        String(caseDoc.provenance.source_url),
      );
      await expect(page.getByTestId('case-provenance')).toContainText('Лицензия:');
      await expect(page.getByTestId('case-provenance')).toContainText('DOI:');

      // Rendered pixels in every expected cell region + independent raw-ADC coordinate check.
      const cellPixels = await signalPixelsPerCell(page, state);
      expect(cellPixels).toHaveLength(expectedCells);
      for (let i = 0; i < cellPixels.length; i++) {
        expect(cellPixels[i], `${item.ecg_id} cell ${i} signal ink`).toBeGreaterThan(20);
      }
      // The trace goes on to the right edge of every cell: no empty paper after the end of the record.
      // Where every sample of the strip is beyond the top or bottom of its row, the row clips it (ptbxl-3301 V4
      // ends 1.75 mV above its median): the strip may be empty there.
      const edgePixels = await signalPixelsPerCell(page, state, EDGE_SHARE, 1);
      const edgeRecord = loadRecord(item.ecg_id);
      for (let i = 0; i < edgePixels.length; i++) {
        if (!edgeSamplesInRow(edgeRecord, state, state.layout.cells[i])) continue;
        expect(edgePixels[i], `${item.ecg_id} cell ${i} signal ink at its right edge`).toBeGreaterThan(0);
      }
      expect(await independentSamplePointCheck(page, item, state)).toBe(true);

      // Annotation availability matches dataset capability; no fabrication for labels-only records.
      await page.getByTestId('annotations-toggle').click();
      await expect
        .poll(async () => {
          const st = await getEcgState(page, 'case-ecg');
          if (!st.showAnnotations) return false;
          if (st.annotationsAvailable !== item.has_annotations) return false;
          return item.has_annotations
            ? (st.summary?.annotationMarkersDrawn ?? 0) > 0
            : (st.summary?.annotationMarkersDrawn ?? 0) === 0;
        })
        .toBe(true);

      // Correct answers -> 100%, explanation, normalized topics, raw labels, limitations, citations.
      await answerAllTasksCorrect(page, caseDoc);
      await answerProtocol(page, caseDoc);
      await page.getByTestId('submit-case').click();
      await expect(page.getByTestId('results-screen')).toBeVisible();
      await expect(page.getByTestId('result-percentage')).toHaveText('100%');
      await expect(page.getByTestId('result-status')).toHaveText('Зачтено');
      const explanation = page.getByTestId('case-explanation');
      await expect(explanation).toBeVisible();
      await expect(page.getByTestId('results-screen')).toContainText(`зачёт с ${caseDoc.passing_score}`);
      const labels = page.getByTestId('case-dataset-labels');
      for (const nd of caseDoc.normalized_diagnoses) {
        await expect(labels).toContainText(nd.taxonomy_id);
        await expect(explanation).toContainText(nd.name_ru);
      }
      if (caseDoc.normalized_diagnoses.length === 0) {
        await expect(explanation).toContainText('диагностические метки для этой записи не назначались');
      }
      await expect(labels).toContainText(caseDoc.source_labels_note);
      await expect(labels.locator('summary', { hasText: 'Метки набора данных' })).toBeVisible();
      await expect(explanation.locator('summary', { hasText: 'Ограничения и предупреждения' })).toBeVisible();
      const citationDetails = page.getByTestId('claim-citations');
      await expect(citationDetails).toBeVisible();
      await citationDetails.locator('summary').first().click();
      await expect(citationDetails.locator('[data-testid^="claim-"]').first()).toBeVisible();
      await expect(citationDetails).toContainText('не проверено врачом');
      await expect(citationDetails.locator('a[target="_blank"]').first()).toHaveAttribute(
        'rel',
        /noreferrer/,
      );
      const taskCriteria = caseDoc.tasks[0].criteria_ids[0];
      await expect(page.getByTestId('results-screen')).toContainText(taskCriteria);
      // Correct-answer overlay reveals real annotations when available.
      await expect.poll(async () => (await getEcgState(page, 'case-ecg')).showAnnotations).toBe(true);
      if (item.has_annotations) {
        await expect
          .poll(async () => {
            const st = await getEcgState(page, 'case-ecg');
            return st.annotationsAvailable && (st.summary?.annotationMarkersDrawn ?? 0) > 0;
          })
          .toBe(true);
      }

      // Incorrect (empty) attempt -> 0%, explicit failure feedback, retry button and afterResult navigation.
      await page.getByTestId('case-retry').click();
      await expect(page.getByTestId('results-screen')).toHaveCount(0);
      await page.getByTestId('submit-case').click();
      await expect(page.getByTestId('results-screen')).toBeVisible();
      await expect(page.getByTestId('result-percentage')).toHaveText('0%');
      await expect(page.getByTestId('result-status')).toHaveText('Не зачтено');
      await expect(page.getByTestId('result-task-' + caseDoc.tasks[0].task_id)).toBeVisible();

      // Partial scoring where structurally supported by the rubric.
      if (canPartiallyScore(caseDoc)) {
        await page.getByTestId('case-retry').click();
        await expect(page.getByTestId('results-screen')).toHaveCount(0);
        await answerPartial(page, caseDoc);
        await page.getByTestId('submit-case').click();
        await expect(page.getByTestId('results-screen')).toBeVisible();
        const pct = percentOf(await page.getByTestId('result-percentage').textContent());
        expect(pct, `${item.ecg_id} partial score`).toBeGreaterThan(0);
        expect(pct, `${item.ecg_id} partial score`).toBeLessThan(100);
      }

      // Progress in localStorage reflects attempts on this real case.
      const stored = JSON.parse(
        (await page.evaluate(() => localStorage.getItem('medical-ecg-progress-v2'))) ?? '{}',
      );
      expect(stored.cases[item.case_id]).toBeTruthy();
      expect(stored.cases[item.case_id].attempts).toBeGreaterThanOrEqual(2);
      expect(errors).toEqual([]);
    });
  }
});
