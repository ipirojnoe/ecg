// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../../src/app/App';
import { ROOT, installBrowser } from './browser';

beforeAll(installBrowser);

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.location.hash = '#/';
});

describe('App component behavior', () => {
  it('renders the home page and warns about educational use', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: /Учитесь читать реальные/i })).toBeTruthy();
    expect(screen.getByTestId('global-disclaimer').textContent).toContain('Не является медицинским изделием');
    expect(screen.getByTestId('header-daily-goal').textContent).toContain('0 / 3');
    // The hero states the real number of distinct ECG records in the published case index.
    const index = JSON.parse(readFileSync(join(ROOT, 'public/data/cases/index.json'), 'utf-8')) as {
      cases: { ecg_id: string }[];
    };
    const records = new Set(index.cases.map((c) => c.ecg_id)).size;
    expect(records).toBe(175);
    expect(await screen.findByText(/175\sцифровых записей из открытых наборов PTB-XL/)).toBeTruthy();
  });

  it('navigates to reference, searches and opens a sourced card with quotations', async () => {
    window.location.hash = '#/reference';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Справочник ЭКГ' })).toBeTruthy();
    const search = await screen.findByTestId('reference-search');
    fireEvent.change(search, { target: { value: 'фибрилляция' } });
    expect(await screen.findByTestId('reference-item-DX-020')).toBeTruthy();
    fireEvent.click(screen.getByTestId('reference-item-DX-020'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Фибрилляция предсердий' })).toBeTruthy();
    fireEvent.click(screen.getAllByText(/^Цитаты/)[0]);
    expect(screen.getAllByText(/не проверено врачом/i).length).toBeGreaterThan(0);
  });

  it('shows a formerly draft card with traceable sources and no draft notice', async () => {
    window.location.hash = '#/reference/DX-029';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: /Желудочковая парасистолия/i })).toBeTruthy();
    expect(await screen.findByTestId('claim-citations')).toBeTruthy();
    expect(screen.queryByTestId('draft-card-notice')).toBeNull();
  });

  it('renders a lesson with theory, example preview button and quiz', async () => {
    window.location.hash = '#/learn/L1-M1';
    render(<App />);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Электрофизиология и принципы регистрации/i }),
    ).toBeTruthy();
    expect(screen.getByText(/Нормальный ритм задаёт синусовый узел/i)).toBeTruthy();
    expect(screen.getByTestId('lesson-example-case-ptbxl-3')).toBeTruthy();
    expect(screen.getByTestId('quiz-submit')).toBeTruthy();
    fireEvent.click(screen.getByTestId('quiz-submit'));
    expect(await screen.findByTestId('quiz-result')).toBeTruthy();
  });

  it('solves a real clinical case, scores it, shows sources and persists progress', async () => {
    window.location.hash = '#/case/case-ptbxl-3?mode=free';
    render(<App />);
    expect(await screen.findByTestId('case-workstation')).toBeTruthy();
    fireEvent.click(screen.getByTestId('protocol-mode-quick'));
    expect(screen.getByRole('region', { name: 'Задания' })).toBeTruthy();
    const options = await screen.findAllByRole('checkbox');
    expect(options.length).toBeGreaterThan(0);
    // Canonical groups (T1.4): every group is answered, «NONE» where the ECG has no findings in that group.
    const task = 'case-ptbxl-3-diagnosis';
    for (const id of [
      'rhythm_conduction-DX-001',
      'morphology-NONE',
      'ischemia_repolarization-NONE',
      'other-EXT-18',
    ])
      fireEvent.click(screen.getByTestId(`option-${task}-${id}`));
    fireEvent.click(screen.getByTestId('submit-case'));
    expect(await screen.findByTestId('results-screen')).toBeTruthy();
    expect(screen.getByTestId('result-percentage').textContent).toBe('100%');
    expect(screen.getByText(/Темы этой записи/)).toBeTruthy();
    // T2.1: English mapping notes left the student explanation and are shown verbatim with the source labels.
    const notes = screen.getByTestId('mapping-notes');
    expect(notes.textContent).toContain('Синусовый ритм: Rhythm statement; PTB-XL stores rhythm likelihood');
    expect(notes.querySelector('[lang="en"]')).toBeTruthy();
    expect(screen.queryByText(/Ограничения сопоставления/)).toBeNull();
    await waitFor(() => {
      const stored = window.localStorage.getItem('medical-ecg-progress-v2');
      expect(stored).toBeTruthy();
      expect(JSON.parse(stored!).xp).toBeGreaterThan(0);
      expect(JSON.parse(stored!).cases['case-ptbxl-3'].passed).toBe(true);
    });
  });

  it('supports settings theme change and invalid progress import error', async () => {
    window.location.hash = '#/settings';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Настройки' })).toBeTruthy();
    fireEvent.change(screen.getByTestId('theme-select'), { target: { value: 'dark' } });
    expect(document.documentElement.dataset.theme).toBe('dark');
    const file = new File(['{"bad":true}'], 'bad.json', { type: 'application/json' });
    const input = screen.getByTestId('import-progress') as HTMLInputElement;
    Object.defineProperty(file, 'text', { value: async () => '{"bad":true}' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByTestId('import-message')).toBeTruthy();
    expect(screen.getByTestId('import-message').textContent).toMatch(
      /Не удалось импортировать прогресс.+Неверная структура/,
    );
  });

  it('calibration page exposes an accessible ruler and stores the measured factor', async () => {
    window.location.hash = '#/settings/calibration';
    render(<App />);
    expect(await screen.findByTestId('screen-calibration-wizard')).toBeTruthy();
    const ruler = screen.getByRole('img', { name: 'Тестовая полоса 100 мм' });
    expect(ruler.getAttribute('data-testid')).toBe('calibration-ruler');
    fireEvent.change(screen.getByTestId('calibration-measured-mm'), { target: { value: '80' } });
    fireEvent.click(screen.getByTestId('apply-calibration'));
    expect(await screen.findByTestId('calibration-message')).toBeTruthy();
    expect(screen.getByTestId('calibration-status').textContent).toContain('5,00 пикселя на 1 мм');
    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem('medical-ecg-progress-v2') ?? '{}');
      expect(stored.settings.screenCalibrationPxPerMm).toBe(5);
    });
  });

  it('a session counts the first answer to a case: its review offers no second attempt', async () => {
    window.location.hash = '#/practice/shift';
    render(<App />);
    fireEvent.click(await screen.findByTestId('submit-case'));
    expect(await screen.findByTestId('results-screen')).toBeTruthy();
    expect(screen.getByTestId('session-next')).toBeTruthy();
    expect(screen.queryByTestId('case-retry')).toBeNull();
  }, 20_000);

  it('the library shows the «Измерения» section a mastery link opens', async () => {
    window.location.hash = '#/practice/library?section=measurement';
    render(<App />);
    const section = (await screen.findByRole('combobox', { name: 'Раздел' })) as HTMLSelectElement;
    expect(section.value).toBe('measurement');
    expect(section.selectedOptions[0].textContent).toBe('Измерения');
    expect(screen.getByTestId('case-count').textContent).toMatch(/^Найдено: 2\b/);
  });

  it('a retry of the annotations in the viewer also brings back «Показать на ЭКГ» in the review', async () => {
    const fetchMock = vi.mocked(fetch);
    const realFetch = fetchMock.getMockImplementation()!;
    let failing = true;
    fetchMock.mockImplementation(async (input) =>
      failing && String(input).includes('annotations/ludb-1.json')
        ? new Response('', { status: 500 })
        : realFetch(input),
    );
    try {
      window.location.hash = '#/case/case-ludb-1?mode=free';
      render(<App />);
      fireEvent.click(await screen.findByTestId('submit-case'));
      const retry = await screen.findByTestId('annotations-retry');
      expect(screen.queryByTestId('review-show-on-ecg-0')).toBeNull();
      failing = false;
      fireEvent.click(retry);
      expect(await screen.findByTestId('review-show-on-ecg-0')).toBeTruthy();
      expect(screen.queryByTestId('annotations-error')).toBeNull();
    } finally {
      fetchMock.mockImplementation(realFetch);
    }
  }, 20_000);

  it('shows empty review state when no mistakes exist', async () => {
    window.location.hash = '#/mode/review';
    render(<App />);
    expect(await screen.findByTestId('review-empty')).toBeTruthy();
    expect(screen.getByText(/Сейчас нет заданий к повторению/i)).toBeTruthy();
    // The address of the first version is replaced, so saved links keep working.
    expect(window.location.hash).toBe('#/practice/review');
  });
});
