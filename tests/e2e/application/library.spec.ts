import { expect, test, type Page } from '@playwright/test';
import { loadCase, readJson } from '../helpers';

interface IndexLite {
  cases: { case_id: string; difficulty: number; n_leads: number; normalized_taxonomy_ids: string[] }[];
}
const index = readJson<IndexLite>('public/data/cases/index.json').cases;
const rows = (page: Page) => page.locator('[data-testid^="library-result-"]');

async function openLibrary(page: Page, query = ''): Promise<void> {
  await page.goto(`./#/practice/library${query}`);
  await expect(page.getByTestId('case-count')).toBeVisible();
}

test.describe('Library', () => {
  test('filters stand in the address and come back with it', async ({ page }) => {
    await openLibrary(page);
    await expect(page.getByTestId('case-count')).toContainText(`Найдено: ${index.length}`);
    await page.getByLabel('Сложность').selectOption('3');
    await page.getByLabel('Отведения').selectOption('1-2');
    const expected = index.filter((c) => c.difficulty === 3 && c.n_leads < 12).length;
    expect(expected).toBeGreaterThan(0);
    await expect(page.getByTestId('case-count')).toContainText(`Найдено: ${expected} `);
    expect(page.url()).toContain('difficulty=3&leads=1-2');

    await page.reload();
    await expect(page.getByLabel('Сложность')).toHaveValue('3');
    await expect(page.getByLabel('Отведения')).toHaveValue('1-2');
    await expect(rows(page)).toHaveCount(expected);
    // A case and «Back» return to the same list.
    await rows(page)
      .first()
      .getByRole('link', { name: /^Открыть/ })
      .click();
    await expect(page.getByTestId('page-case')).toBeVisible();
    await page.goBack();
    await expect(rows(page)).toHaveCount(expected);
  });

  test('the number finds one record; nothing found offers to reset', async ({ page }) => {
    await openLibrary(page);
    await page.getByTestId('case-search').fill('060');
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByTestId('library-result-case-ptbxl-3')).toBeVisible();
    await page.getByTestId('case-search').fill('999');
    await expect(page.getByTestId('state-empty')).toContainText('Нет ЭКГ по выбранным фильтрам');
    await page.getByTestId('library-reset').click();
    await expect(rows(page)).toHaveCount(index.length);
    await expect(page.getByTestId('case-search')).toHaveValue('');
  });

  test('a topic is chosen by its name', async ({ page }) => {
    await openLibrary(page);
    await page.getByTestId('library-topic').fill('Фибрилляция предсердий');
    const expected = index.filter((c) => c.normalized_taxonomy_ids.includes('DX-020')).length;
    await expect(rows(page)).toHaveCount(expected);
    expect(page.url()).toContain('topic=DX-020');
  });

  test('diagnoses are named only after the case is solved', async ({ page }) => {
    const answer = loadCase('case-ptbxl-3').normalized_diagnoses[0].name_ru;
    const row = page.getByTestId('library-result-case-ptbxl-3');
    await openLibrary(page);
    await expect(rows(page)).toHaveCount(index.length);
    await expect(page.getByText('Правильный ответ')).toHaveCount(0);
    await row.getByRole('link', { name: /^Открыть/ }).click();
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    await openLibrary(page, '?status=errors');
    await expect(rows(page)).toHaveCount(1);
    await expect(row).toContainText(`Правильный ответ: ${answer}`);
    // The comparison follows the same rule.
    await page.goto('./#/compare?a=case-ptbxl-3&b=case-ludb-1');
    const option = (side: 'a' | 'b', value: string) =>
      page.getByTestId(`compare-select-${side}`).locator(`option[value="${value}"]`);
    await expect(page.getByTestId('compare-select-a')).toHaveValue('case-ptbxl-3');
    await expect(page.getByTestId('compare-select-b')).toHaveValue('case-ludb-1');
    await expect(option('a', 'case-ptbxl-3')).toContainText(answer);
    await expect(option('b', 'case-ludb-1')).toHaveText(/^ЭКГ № \d{3}, (базовый|средний|продвинутый)$/);
  });
});
