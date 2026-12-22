import { expect, test } from '@playwright/test';
import { readJson, getEcgState, waitForEcg } from '../helpers';

interface CardsLite {
  cards: {
    taxonomy_id: string;
    kind: string;
    name_ru: string;
    synonyms: string[];
    related_cases: string[];
  }[];
}
interface CurriculumLite {
  modules: { module_id: string; quiz: { question_id: string; correct_ids: string[] }[] }[];
}
const { cards } = readJson<CardsLite>('public/data/medical/cards.json');

test.describe('Lessons, reference and sources', () => {
  test('a footnote of a lesson leads to its source', async ({ page }) => {
    await page.goto('./#/learn/L1-M2');
    await page.getByTestId('lesson-theory').getByTestId('footnote-1').first().click();
    const source = page.getByTestId('claim-citations').locator('li').first();
    await expect(source).toBeFocused();
    await expect(source).toBeInViewport();
    await source.locator('summary').click();
    await expect(source.locator('blockquote').first()).toContainText('«');
  });

  test('an unfinished quiz is kept, passed to the end and started again', async ({ page }) => {
    const module = readJson<CurriculumLite>('public/data/lessons/curriculum.json').modules[1];
    expect(module.quiz.length).toBeGreaterThanOrEqual(8);
    const option = (i: number, id: string) =>
      page.getByTestId(`quiz-${module.quiz[i].question_id}`).getByLabel(new RegExp(`^${id}\\. `));
    await page.goto(`./#/learn/${module.module_id}`);
    for (const id of module.quiz[0].correct_ids) await option(0, id).check();
    await page.reload();
    await expect(option(0, module.quiz[0].correct_ids[0])).toBeChecked();
    for (const [i, question] of module.quiz.entries())
      for (const id of question.correct_ids) await option(i, id).check();
    await page.getByTestId('quiz-submit').click();
    await expect(page.getByTestId('quiz-result')).toContainText('100%');
    await page.getByTestId('quiz-retry').click();
    await expect(page.getByTestId('quiz-result')).toHaveCount(0);
    await expect(page.getByTestId('lesson-quiz').locator('input:checked')).toHaveCount(0);
  });

  test('a topic is found by its synonym and shows its parts, links and annotated examples', async ({
    page,
  }) => {
    const card = cards.find((c) => c.synonyms.length > 0 && !c.name_ru.includes(c.synonyms[0]))!;
    await page.goto('./#/reference');
    await page.getByTestId('reference-search').fill(card.synonyms[0]);
    await expect(page.getByTestId(`reference-item-${card.taxonomy_id}`)).toBeVisible();

    await page.goto('./#/reference/DX-020');
    for (const part of ['definition', 'criteria', 'algorithm', 'differential', 'mistakes', 'related-cases'])
      await expect(page.getByTestId(`topic-${part}`)).toBeVisible();
    const example = page.getByTestId('topic-related-cases').locator('article').first();
    const caseId = (await example.getAttribute('data-testid'))!.replace('topic-example-', '');
    await page.getByTestId(`topic-example-toggle-${caseId}`).click();
    await waitForEcg(page, `topic-canvas-${caseId}`);
    // The annotation is a request of its own and may come after the signal.
    await expect
      .poll(async () => {
        const state = await getEcgState(page, `topic-canvas-${caseId}`);
        return state.showAnnotations && state.annotationsAvailable;
      })
      .toBe(true);
    await page.getByTestId('topic-differential').getByRole('link').first().click();
    await expect(page).toHaveURL(/#\/reference\/(?!DX-020)/);
    await expect(page.getByTestId('topic-definition')).toBeVisible();
  });

  test('sources stand in groups with their quotes inside', async ({ page }) => {
    await page.goto('./#/sources');
    for (const name of ['Клинические рекомендации Минздрава РФ и РКО', 'Статьи', 'Наборы данных ЭКГ'])
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    const source = page.getByTestId('source-rko-2025-af');
    await source.locator('summary').first().click();
    await expect(source.locator('[data-testid^="claim-"]').first()).toBeVisible();
  });

  test('«О проекте» names the blocked topics, the review status and the version', async ({ page }) => {
    const blocked = cards.filter((c) => c.kind === 'mandatory' && c.related_cases.length === 0);
    const { cases } = readJson<{ cases: { expert_review_status: string }[] }>('public/data/cases/index.json');
    const { version } = readJson<{ version: string }>('package.json');
    await page.goto('./#/about');
    const topics = page.getByTestId('about-blocked-topics');
    await expect(topics).toContainText(`Для ${blocked.length} из`);
    await topics.locator('summary').click();
    await expect(topics.getByRole('link')).toHaveText(blocked.map((c) => c.name_ru));
    const unchecked = cases.filter((c) => c.expert_review_status === 'not_expert_reviewed').length;
    await expect(page.getByTestId('about-review-status').locator('tbody tr').last()).toContainText(
      String(unchecked),
    );
    await expect(page.getByTestId('about-build')).toContainText(version);
  });
});
