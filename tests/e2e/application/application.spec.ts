import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { attachErrorCollector, readJson, waitForEcg } from '../helpers';

interface CurriculumLite {
  modules: {
    module_id: string;
    title: string;
    theory: { heading: string; paragraphs: { text: string }[] }[];
    examples: { case_id: string }[];
    quiz: {
      question_id: string;
      type: string;
      options: { id: string; text: string }[];
      correct_ids: string[];
    }[];
  }[];
}

async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.goto(`./#/${hash.replace(/^#?\/?/, '')}`);
}

test.describe('Application — first launch, navigation, content, settings, errors', () => {
  test('first launch dashboard, production subpath, disclaimer and no signal prefetch', async ({ page }) => {
    const errors = attachErrorCollector(page);
    const requests: string[] = [];
    page.on('request', (req) => requests.push(req.url()));
    await page.goto('./');
    await expect(page.getByRole('heading', { level: 1, name: /Учитесь читать реальные/i })).toBeVisible();
    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.getByText(/Не является медицинским изделием/i).first()).toBeVisible();
    await expect(page.getByTestId('header-daily-goal')).toHaveText(/0 \/ 3$/);
    await expect(page.getByTestId('start-daily')).toBeVisible();
    // Nothing is due yet, so the card only explains the schedule.
    await expect(page.getByText('Сегодня повторять нечего.')).toBeVisible();
    await expect(page.getByTestId('open-review')).toHaveCount(0);
    // Wait until recommendations/case index actually loaded.
    await expect(page.locator('[data-testid^="recommended-case-"]').first()).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/medical_ecg/');
    const binRequests = requests.filter((u) => u.endsWith('.bin'));
    expect(binRequests, 'no ECG binaries fetched on initial dashboard').toEqual([]);
    expect(errors).toEqual([]);
  });

  test('navigation covers every screen and preserves shell accessibility landmarks', async ({ page }) => {
    const errors = attachErrorCollector(page);
    await page.goto('./');
    await expect(page.getByTestId('page-home')).toBeVisible();
    // Skip link is the first focusable element in DOM order.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Перейти к содержимому' })).toBeFocused();
    const nav = page.getByRole('navigation', { name: 'Основная навигация' });
    const targets: { label: string; testId: string; heading: RegExp | string }[] = [
      { label: 'Обучение', testId: 'page-learn', heading: 'Программа обучения' },
      { label: 'Практика', testId: 'page-practice', heading: 'Режимы практики' },
      { label: 'Справочник', testId: 'page-reference', heading: 'Справочник ЭКГ' },
      { label: 'Прогресс', testId: 'page-progress', heading: 'Прогресс' },
      { label: 'Главная', testId: 'page-home', heading: /Учитесь читать реальные/i },
    ];
    for (const t of targets) {
      await nav.getByRole('link', { name: t.label, exact: true }).click();
      await expect(page.getByTestId(t.testId)).toBeVisible();
      await expect(page.getByRole('heading', { level: 1, name: t.heading })).toBeVisible();
      await expect(nav.getByRole('link', { name: t.label, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
    }
    // Secondary sections live behind «Ещё».
    for (const { id, heading } of [
      { id: 'sources', heading: 'Источники' },
      { id: 'settings', heading: 'Настройки' },
      { id: 'about', heading: 'О проекте' },
    ]) {
      await page.getByTestId('nav-more').click();
      await page.getByTestId(`nav-more-item-${id}`).click();
      await expect(page.getByTestId(`page-${id}`)).toBeVisible();
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expect(page.getByTestId(`nav-more-item-${id}`)).toBeHidden();
      await expect(page.getByTestId(`nav-more-item-${id}`)).toHaveAttribute('aria-current', 'page');
    }
    // Comparison is reachable from practice, history and achievements from progress.
    await nav.getByRole('link', { name: 'Практика', exact: true }).click();
    await page.getByRole('link', { name: 'Сравнить две ЭКГ' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Сравнение ЭКГ' })).toBeVisible();
    await nav.getByRole('link', { name: 'Прогресс', exact: true }).click();
    await page.getByRole('link', { name: 'Достижения' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Достижения' })).toBeVisible();
    await nav.getByRole('link', { name: 'Прогресс', exact: true }).click();
    await page.getByRole('link', { name: 'История результатов' }).click();
    await expect(page.getByTestId('page-history')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'История результатов' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('reference: search, sections and a sourced card with its citations', async ({ page }) => {
    await gotoHash(page, '/reference');
    await expect(page.getByTestId('page-reference')).toBeVisible();
    await expect(page.getByTestId('reference-count')).toContainText('из 132');
    await page.getByTestId('reference-search').fill('фибрилляция');
    await expect(page.getByTestId('reference-item-DX-020')).toBeVisible();
    await page.getByTestId('reference-item-DX-020').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Фибрилляция предсердий' })).toBeVisible();
    await expect(page.getByTestId('reference-card')).toContainText('источники сверены');
    await expect(page.getByTestId('reference-card')).toContainText('не проверено врачом');
    const citationDetails = page.getByTestId('claim-citations');
    await citationDetails.locator('summary').first().click();
    await expect(citationDetails.locator('[data-testid^="claim-"]').first()).toBeVisible();
    await expect(citationDetails.locator('[data-testid^="claim-"]').first()).toContainText(
      'не проверено врачом',
    );
    await page.getByRole('link', { name: 'Справочник ЭКГ' }).click();
    await expect(page.getByTestId('page-reference')).toBeVisible();
    await page.getByRole('button', { name: /^Инфаркт миокарда/ }).click();
    await expect(page.getByTestId('reference-item-DX-020')).toHaveCount(0);
    await page.getByTestId('reference-search').fill('парасистолия');
    await expect(page.getByTestId('reference-count')).toContainText('Показано: 0 из 132');
    await page.getByTestId('state-empty').getByRole('button', { name: 'Показать все темы' }).click();
    await expect(page.getByTestId('reference-count')).toContainText('Показано: 132 из 132');
    await page.getByTestId('reference-search').fill('парасистолия');
    // No open record shows this topic: the list says so before the topic is opened.
    await expect(page.getByTestId('reference-item-DX-029')).toContainText('нет открытых записей');
    await page.getByTestId('reference-item-DX-029').click();
    await expect(page.getByTestId('reference-card')).toContainText('источники сверены');
    await expect(page.getByTestId('draft-card-notice')).toHaveCount(0);
    await gotoHash(page, '/reference/DX-999');
    await expect(page.getByTestId('state-not-found')).toBeVisible();
  });

  test('lesson: theory, lazy real ECG example, quiz grading and progress persistence', async ({ page }) => {
    const errors = attachErrorCollector(page);
    const requests: string[] = [];
    page.on('request', (req) => requests.push(req.url()));
    const curriculum = readJson<CurriculumLite>('public/data/lessons/curriculum.json');
    const module = curriculum.modules[0];
    await gotoHash(page, `/learn/${module.module_id}`);
    await expect(page.getByRole('heading', { level: 1, name: module.title })).toBeVisible();
    await expect(page.getByText(/Нормальный ритм задаёт синусовый узел/i)).toBeVisible();
    await expect(page.getByTestId(`lesson-example-${module.examples[0].case_id}`)).toBeVisible();
    expect(requests.filter((u) => u.endsWith('.bin'))).toEqual([]);
    // Open example — signal is fetched lazily only after user action.
    await page
      .getByRole('button', { name: /^Показать ЭКГ/ })
      .first()
      .click();
    const testId = `lesson-canvas-${module.examples[0].case_id}`;
    await waitForEcg(page, testId);
    expect(requests.some((u) => u.endsWith('.bin'))).toBe(true);
    await page
      .getByRole('button', { name: /^Скрыть ЭКГ/ })
      .first()
      .click();
    // Answer all quiz questions correctly and submit.
    for (const q of module.quiz) {
      const block = page.getByTestId(`quiz-${q.question_id}`);
      for (const id of q.correct_ids) {
        const idx = q.options.findIndex((o) => o.id === id);
        await block.locator('input').nth(idx).check();
      }
    }
    await page.getByTestId('quiz-submit').click();
    await expect(page.getByTestId('quiz-result')).toBeVisible();
    await expect(page.getByTestId('quiz-result')).toContainText('100%');
    await expect(page.getByTestId('quiz-result')).toContainText('модуль зачтён');
    const stored = JSON.parse(
      (await page.evaluate(() => localStorage.getItem('medical-ecg-progress-v2'))) ?? '{}',
    );
    expect(stored.completedModules).toContain(module.module_id);
    expect(stored.xp).toBeGreaterThan(0);
    await page.getByTestId('quiz-retry').click();
    await page.getByTestId('quiz-submit').click();
    await expect(page.getByTestId('quiz-result')).toContainText('для зачёта нужно не меньше 70%');
    expect(errors).toEqual([]);
  });

  test('sources viewer: source registry, claims, quotations and licenses', async ({ page }) => {
    await gotoHash(page, '/sources');
    await expect(page.getByTestId('page-sources')).toBeVisible();
    await expect(page.getByTestId('tab-sources')).toContainText('Источники (119)');
    await expect(page.getByTestId('source-aha-2007-part1')).toBeVisible();
    await page.getByTestId('sources-search').fill('kfzx-aw45');
    await expect(page.getByTestId('source-physionet-ptb-xl')).toBeVisible();
    await expect(page.getByTestId('page-sources')).toContainText('CC-BY-4.0');
    await page.getByTestId('sources-search').fill('');
    await page.getByTestId('tab-claims').click();
    await expect(page.getByTestId('tab-claims')).toContainText('Утверждения и цитаты (491)');
    await page.getByTestId('sources-search').fill('CLM-NSR-MECHANISM');
    const row = page.getByTestId('claim-row-CLM-NSR-MECHANISM');
    await expect(row).toBeVisible();
    await expect(row.locator('blockquote')).toContainText('«');
    await expect(row).toContainText('не проверено врачом');
    await expect(row.getByRole('link', { name: 'Открыть источник' })).toHaveAttribute('rel', /noreferrer/);
    await expect(row).toContainText('Ограничения:');
  });

  test('settings: theme/display, valid export/import, invalid and oversize import, reset', async ({
    page,
  }) => {
    await gotoHash(page, '/settings');
    await expect(page.getByTestId('page-settings')).toBeVisible();
    await page.getByTestId('theme-select').selectOption('dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByTestId('default-speed-select').selectOption('50');
    await page.getByTestId('default-gain-select').selectOption('20');
    await page.getByTestId('interpretation-mode-select').selectOption('quick');
    await page.getByTestId('daily-goal-select').selectOption('5');
    await expect(page.getByTestId('header-daily-goal')).toHaveText(/0 \/ 5$/);
    await expect(page.getByTestId('calibration-status')).toContainText('Калибровка не выполнена');
    await page.getByTestId('reduce-motion-toggle').check();
    await expect(page.locator('html')).toHaveAttribute('data-reduce-motion', 'true');
    await page.reload();
    await expect(page.getByTestId('theme-select')).toHaveValue('dark');
    await expect(page.getByTestId('default-speed-select')).toHaveValue('50');
    await expect(page.getByTestId('default-gain-select')).toHaveValue('20');
    // Screen calibration stores and applies a CSS px/mm factor.
    await page.getByRole('link', { name: 'Калибровка экрана' }).click();
    await expect(page.getByTestId('screen-calibration-wizard')).toBeVisible();
    await page.getByTestId('calibration-measured-mm').fill('80');
    await page.getByTestId('apply-calibration').click();
    await expect(page.getByTestId('calibration-message')).toContainText('5,00 пикселя на 1 мм');
    await expect(page.getByTestId('calibration-status')).toContainText('5,00 пикселя на 1 мм');
    await expect(page.getByTestId('calibration-ruler-calibrated')).toBeVisible();
    // A bank card works without a ruler: its outline is moved to the size of the real card.
    await page.getByTestId('calibration-card-size').fill('428');
    await page.getByTestId('apply-card-calibration').click();
    await expect(page.getByTestId('calibration-status')).toContainText('5,00 пикселя на 1 мм');
    const grid = await page.getByTestId('calibration-grid').boundingBox();
    expect(grid!.width).toBeCloseTo(250, 0);
    await page.getByRole('link', { name: 'Настройки' }).click();
    await expect(page.getByTestId('calibration-status')).toContainText('5,00 пикселя на 1 мм');
    // Export download.
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-progress').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^ecg-progress-\d{4}-\d{2}-\d{2}\.json$/);
    await expect(page.getByTestId('toast')).toContainText('Прогресс сохранён в файл');
    const exportPath = test.info().outputPath('exported-progress.json');
    await download.saveAs(exportPath);
    const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
    expect(exported.version).toBe(2);
    expect(exported.settings.defaultSpeed).toBe(50);
    expect(exported.settings.defaultGain).toBe(20);
    expect(exported.settings.screenCalibrationPxPerMm).toBe(5);
    expect(exported.settings.interpretationMode).toBe('quick');
    expect(exported.settings.dailyGoal).toBe(5);
    // Invalid import: prototype pollution key rejected, no pollution.
    const badPath = test.info().outputPath('bad-progress.json');
    writeFileSync(badPath, '{"__proto__":{"polluted":true},"version":1}', 'utf8');
    await page.getByTestId('import-progress').setInputFiles(badPath);
    await expect(page.getByTestId('import-message')).toHaveAttribute('role', 'alert');
    expect(await page.evaluate(() => (({}) as Record<string, unknown>).polluted)).toBeUndefined();
    // Oversize (>250 KB) rejected before parse.
    const bigPath = test.info().outputPath('big-progress.json');
    writeFileSync(bigPath, `{"padding":"${'x'.repeat(260_000)}"}`, 'utf8');
    await page.getByTestId('import-progress').setInputFiles(bigPath);
    await expect(page.getByTestId('import-message')).toContainText('слишком большой');
    // Valid import: replaces settings with edited exported payload.
    const good = {
      ...exported,
      settings: { ...exported.settings, theme: 'light', defaultSpeed: 25, defaultGain: 10 },
    };
    const goodPath = test.info().outputPath('good-progress.json');
    writeFileSync(goodPath, JSON.stringify(good), 'utf8');
    await page.getByTestId('import-progress').setInputFiles(goodPath);
    await expect(page.getByTestId('import-message')).toContainText('Прогресс импортирован');
    await expect(page.getByTestId('theme-select')).toHaveValue('light');
    await expect(page.getByTestId('default-speed-select')).toHaveValue('25');
    // Reset requires confirmation.
    await page.getByTestId('reset-progress').click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('Сбросить весь прогресс?');
    await page.getByTestId('confirm-reset').click();
    await expect(page.getByTestId('import-message')).toContainText('Прогресс сброшен');
    await expect(page.getByText('Сейчас: 0 решённых случаев')).toBeVisible();
    await expect(page.getByTestId('theme-select')).toHaveValue('system');
  });

  test('network failure shows retry UI for signal and case, then recovers', async ({ page }) => {
    let failSignal = true;
    await page.route('**/data/ecg/signals/ptbxl-3.bin', async (route) => {
      if (failSignal)
        await route.fulfill({ status: 500, contentType: 'text/plain', body: 'simulated failure' });
      else await route.continue();
    });
    await gotoHash(page, '/case/case-ptbxl-3?mode=free');
    await expect(page.getByTestId('page-case')).toBeVisible();
    await expect(page.getByTestId('ecg-error')).toBeVisible();
    await expect(page.getByTestId('ecg-error')).toContainText('Не удалось загрузить сигнал');
    failSignal = false;
    await page.getByTestId('ecg-retry').click();
    const state = await waitForEcg(page, 'case-ecg');
    expect(state.signalLoaded).toBe(true);
    await expect(page.getByTestId('ecg-error')).toHaveCount(0);
    // A failed case file can be retried as well.
    let failCase = true;
    await page.route('**/data/cases/case-ludb-1.json', async (route) => {
      if (failCase)
        await route.fulfill({ status: 500, contentType: 'text/plain', body: 'simulated failure' });
      else await route.continue();
    });
    await gotoHash(page, '/case/case-ludb-1?mode=free');
    await expect(page.getByTestId('state-error')).toContainText('Не удалось загрузить случай');
    failCase = false;
    await page.getByTestId('state-retry').click();
    await waitForEcg(page, 'case-ecg');
    // An address without a case is not an error to retry.
    await gotoHash(page, '/case/case-does-not-exist?mode=free');
    await expect(page.getByTestId('state-not-found')).toBeVisible();
    await expect(page.getByTestId('state-retry')).toHaveCount(0);
  });
});
