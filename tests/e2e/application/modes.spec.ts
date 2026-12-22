import { expect, test, type Page } from '@playwright/test';
import {
  answerAllTasksCorrect,
  answerProtocol,
  attachErrorCollector,
  loadCase,
  waitForEcg,
} from '../helpers';

async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.goto(`./#/${hash.replace(/^#?\/?/, '')}`);
}

/** The case that is open now, answered in full: the tasks and the graded fields of the protocol. */
async function answerOpenCase(page: Page, viewerId: string): Promise<string> {
  await waitForEcg(page, viewerId);
  const caseId = `case-${await page.getByTestId(`${viewerId}-wrapper`).getAttribute('data-ecg-id')}`;
  const caseDoc = loadCase(caseId);
  await answerAllTasksCorrect(page, caseDoc);
  await answerProtocol(page, caseDoc);
  await page.getByTestId('submit-case').click();
  return caseId;
}

async function completeSessionEmpty(page: Page, mode: 'exam' | 'daily' | 'shift'): Promise<void> {
  await gotoHash(page, `/practice/${mode}`);
  for (let i = 0; i < 3; i++) {
    await waitForEcg(page, `session-${mode}-${i}-ecg`);
    await expect(page.getByTestId(`session-${mode}`)).toContainText(`Случай ${i + 1} из 3`);
    await page.getByTestId('submit-case').click();
    if (mode === 'exam') {
      // The review of an exam waits for its summary.
      await expect(page.getByText('Ответ принят')).toBeVisible();
      await expect(page.getByTestId('results-screen')).toHaveCount(0);
    } else {
      await expect(page.getByTestId('result-percentage')).toHaveText('0%');
      await expect(page.getByTestId('result-status')).toContainText('Не зачтено');
      // The session counts the first answer: a second one would add the case twice and skip another.
      await expect(page.getByTestId('case-retry')).toHaveCount(0);
      await expect(page.getByTestId('case-to-theory')).toBeVisible();
    }
    await page.getByTestId('session-next').click();
  }
  await expect(page.getByTestId('session-percentage')).toHaveText('0%');
  await expect(page.getByTestId('session-summary').locator('tbody tr')).toHaveCount(3);
}

test.describe('Application — all seven practice modes', () => {
  test('modes catalog lists all 7 modes and campaign starts with the next module', async ({ page }) => {
    const errors = attachErrorCollector(page);
    await gotoHash(page, '/practice');
    await expect(page.getByTestId('page-practice')).toBeVisible();
    for (const id of ['campaign', 'shift', 'detective', 'free', 'review', 'exam', 'daily']) {
      await expect(page.getByTestId(`practice-mode-${id}`)).toBeVisible();
      await expect(page.getByTestId(`start-mode-${id}`)).toHaveAttribute(
        'href',
        id === 'free' ? '#/practice/library' : `#/practice/${id}`,
      );
    }
    await page.getByTestId('start-mode-campaign').click();
    await expect(page.getByTestId('campaign-mode')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Кампания' })).toBeVisible();
    await expect(page.getByTestId('campaign-next')).toContainText('Начать кампанию');
    await page.getByTestId('campaign-next').click();
    await expect(page.getByTestId('page-lesson')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: /Электрофизиология и принципы регистрации/i }),
    ).toBeVisible();
    // Roadmap lists levels and modules.
    await page.getByRole('link', { name: 'Программа обучения' }).click();
    await expect(page.getByTestId('page-learn')).toBeVisible();
    await expect(page.getByTestId('campaign-progress')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('clinical shift mode loads an adaptive 3-case session', async ({ page }) => {
    await gotoHash(page, '/practice/shift');
    await expect(page.getByTestId('session-shift')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Клиническая смена' })).toBeVisible();
    await expect(page.getByTestId('session-shift')).toContainText('Случай 1 из 3');
    await waitForEcg(page, 'session-shift-0-ecg');
    await expect(page.getByTestId('case-workstation')).toBeVisible();
  });

  test('ECG detective reveals hints, switches cases and records hint-adjusted attempt', async ({ page }) => {
    await gotoHash(page, '/practice/detective');
    await expect(page.getByTestId('detective-mode')).toBeVisible();
    await waitForEcg(page, 'detective-ecg');
    const firstEcg = await page.getByTestId('detective-ecg-wrapper').getAttribute('data-ecg-id');
    await page.getByTestId('detective-hint').click();
    await expect(page.getByTestId('hint-0')).toBeVisible();
    await expect(page.getByTestId('detective-mode')).toContainText('Подсказки уменьшают очки опыта');
    const hintButton = page.getByTestId('detective-hint');
    while (!(await hintButton.isDisabled())) {
      await hintButton.click();
    }
    await expect(page.getByTestId('hint-0')).toBeVisible();
    await page.getByTestId('detective-another').click();
    await expect
      .poll(async () => page.getByTestId('detective-ecg-wrapper').getAttribute('data-ecg-id'))
      .not.toBe(firstEcg);
    await waitForEcg(page, 'detective-ecg');
    await answerOpenCase(page, 'detective-ecg');
    await expect(page.getByTestId('result-percentage')).toHaveText('100%');
    await expect(page.getByTestId('case-explanation')).toBeVisible();
  });

  test('exam session: complete all 3 cases, summary, history and analytics/achievements', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await completeSessionEmpty(page, 'exam');
    await expect(page.getByTestId('session-summary')).toContainText('Порог 70% не достигнут');
    await page.getByRole('link', { name: 'История результатов' }).click();
    await expect(page.getByTestId('page-history')).toBeVisible();
    await expect(page.getByTestId('page-history')).toContainText('Экзамен');
    await expect(page.getByTestId('page-history')).toContainText(/0 из \d{3}0%/);
    await gotoHash(page, '/progress');
    await expect(page.getByTestId('page-progress')).toBeVisible();
    await expect(page.getByTestId('page-progress')).toContainText('К повторению');
    await gotoHash(page, '/progress/achievements');
    await expect(page.getByTestId('page-achievements')).toBeVisible();
    await expect(page.locator('[data-testid^="achievement-"]')).toHaveCount(13);
    expect(errors).toEqual([]);
  });

  test('daily challenge is deterministic for a fixed date, completes and marks dashboard done', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-01-15T10:00:00Z'));
    // Progress must be saved no later than the summary appears: closing the tab right away must not lose it.
    await page.addInitScript(() => {
      const w = window as unknown as { __savedWhenSummaryAppeared?: string | null };
      new MutationObserver(() => {
        if (
          w.__savedWhenSummaryAppeared === undefined &&
          document.querySelector('[data-testid="session-summary"]')
        )
          w.__savedWhenSummaryAppeared = localStorage.getItem('medical-ecg-progress-v2');
      }).observe(document, { childList: true, subtree: true });
    });
    await completeSessionEmpty(page, 'daily');
    const savedWithSummary = JSON.parse(
      (await page.evaluate(
        () => (window as unknown as { __savedWhenSummaryAppeared?: string }).__savedWhenSummaryAppeared,
      )) ?? '{}',
    );
    expect(savedWithSummary.daily?.['2026-01-15']?.completed).toBe(true);
    expect(savedWithSummary.sessions?.some((s: { mode: string }) => s.mode === 'daily')).toBe(true);
    await expect(page.getByTestId('session-summary')).toBeVisible();
    await expect(page.getByTestId('session-summary')).toContainText('Ежедневный набор: результаты сессии');
    const stored = JSON.parse(
      (await page.evaluate(() => localStorage.getItem('medical-ecg-progress-v2'))) ?? '{}',
    );
    expect(stored.daily['2026-01-15'].completed).toBe(true);
    expect(stored.sessions.some((s: { mode: string }) => s.mode === 'daily')).toBe(true);
    await gotoHash(page, '/');
    await expect(page.getByTestId('home-daily')).toContainText('Ежедневный набор выполнен');
    await expect(page.getByTestId('start-daily')).toContainText('Открыть выполненный набор');
  });

  test('mistake review is empty initially and receives failed tasks after an incorrect case', async ({
    page,
  }) => {
    await gotoHash(page, '/practice/review');
    await expect(page.getByTestId('review-empty')).toBeVisible();
    await gotoHash(page, '/case/case-ptbxl-3?mode=free');
    await waitForEcg(page, 'case-ecg');
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    await expect(page.getByTestId('result-percentage')).toHaveText('0%');
    await gotoHash(page, '/practice/review');
    await expect(page.getByTestId('session-review')).toBeVisible();
    await expect(page.getByTestId('session-review')).toContainText('Работа над ошибками');
    await waitForEcg(page, 'session-review-0-ecg');
    // Resolve the review by answering correctly and finishing the session.
    await answerOpenCase(page, 'session-review-0-ecg');
    await expect(page.getByTestId('result-percentage')).toHaveText('100%');
    await page.getByTestId('session-next').click();
    await expect(page.getByTestId('session-summary')).toBeVisible();
    await expect
      .poll(async () => {
        const stored = JSON.parse(
          (await page.evaluate(() => localStorage.getItem('medical-ecg-progress-v2'))) ?? '{}',
        );
        return (
          Array.isArray(stored.sessions) && stored.sessions.some((s: { mode: string }) => s.mode === 'review')
        );
      })
      .toBe(true);
  });

  for (const mode of ['shift', 'daily', 'exam'] as const)
    test(`${mode}: right answers give 100%, «Ещё раз» starts a new session without a reload`, async ({
      page,
    }) => {
      const errors = attachErrorCollector(page);
      await gotoHash(page, `/practice/${mode}`);
      await page.evaluate(() => Object.assign(window, { __samePage: true }));
      const solved: string[] = [];
      for (let i = 0; i < 3; i++) {
        solved.push(await answerOpenCase(page, `session-${mode}-${i}-ecg`));
        await page.getByTestId('session-next').click();
      }
      await expect(page.getByTestId('session-percentage')).toHaveText('100%');
      await expect(page.getByTestId('session-summary')).toContainText('Сессия зачтена');
      // Every solved case can be reviewed from the summary with the given answers.
      await page.getByTestId(`session-review-${solved[1]}`).click();
      await expect(page.getByTestId('result-percentage')).toHaveText('100%');
      await page.getByTestId('session-back-to-summary').click();
      await page.getByTestId('session-again').click();
      await expect(page.getByTestId(`session-${mode}`)).toContainText('Случай 1 из 3');
      expect(await page.evaluate(() => '__samePage' in window)).toBe(true);
      expect(errors).toEqual([]);
    });

  test('a session goes on after a reload and can be ended early', async ({ page }) => {
    await gotoHash(page, '/practice/shift');
    await answerOpenCase(page, 'session-shift-0-ecg');
    await page.getByTestId('session-next').click();
    await waitForEcg(page, 'session-shift-1-ecg');
    const second = await page.getByTestId('session-shift-1-ecg-wrapper').getAttribute('data-ecg-id');
    // The home page offers to continue it.
    await gotoHash(page, '/');
    await page.reload();
    await expect(page.getByTestId('home-continue')).toContainText('Случай 2 из 3');
    await page.getByTestId('home-continue').getByRole('link', { name: 'Продолжить' }).click();
    await waitForEcg(page, 'session-shift-1-ecg');
    await expect(page.getByTestId('session-shift-1-ecg-wrapper')).toHaveAttribute('data-ecg-id', second!);

    await page.getByTestId('session-end').click();
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Завершить' }).click();
    await expect(page.getByTestId('session-summary')).toContainText('решено 1 из 3');
    await gotoHash(page, '/progress/history');
    await expect(page.getByTestId('progress-history-table')).toHaveCount(0);
    await expect(page.getByTestId('history-cases-table').locator('tbody tr')).toHaveCount(1);
  });

  test('progress follows a solved case: mastery, the daily goal and the accuracy of measurements', async ({
    page,
  }) => {
    await gotoHash(page, '/progress');
    await expect(page.getByTestId('progress-mastery')).toContainText('Пока нет результатов');
    await expect(page.getByTestId('progress-accuracy')).toContainText('Пока нет измерений');
    await gotoHash(page, '/case/case-ludb-1?mode=free');
    await answerOpenCase(page, 'case-ecg');
    await expect(page.getByTestId('result-percentage')).toHaveText('100%');
    await expect(page.getByTestId('header-daily-goal')).toHaveText(/1 \/ 3$/);
    await gotoHash(page, '/progress');
    await expect(page.getByTestId('progress-mastery').getByRole('meter').first()).toHaveAttribute(
      'aria-valuenow',
      '100',
    );
    await expect(page.getByTestId('progress-calendar').locator('li').last()).toContainText('решено 1 из 3');
    await expect(
      page.getByTestId('progress-accuracy').locator('tbody tr').filter({ hasText: 'QRS' }),
    ).toContainText('0 мс');
  });
});
