// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../../src/app/App';
import { computeLayout } from '../../src/ecg/layout';
import { computeScale } from '../../src/ecg/transform';
import { CaseSchema, RecordSchema } from '../../src/medical/schemas';
import { installBrowser } from './browser';

const read = (path: string): unknown => JSON.parse(readFileSync(`public/data/${path}`, 'utf8'));
const caseDoc = CaseSchema.parse(read('cases/case-ludb-1.json'));
const record = RecordSchema.parse(read('ecg/records/ludb-1.json'));
const layout = computeLayout({
  recordLeads: record.leads,
  selectedLead: 'all',
  scale: computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 1 }),
  viewStartMs: 0,
  durationMs: record.duration_seconds * 1000,
});
const strip = layout.rhythmStripe!;

const field = (id: string) => screen.getByTestId(`protocol-field-${id}`) as HTMLInputElement;
const type = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });
const text = (id: string) => (screen.getByTestId(id).textContent ?? '').replace(/\s/g, ' ');

async function openCase() {
  window.location.hash = '#/case/case-ludb-1?mode=free';
  render(<App />);
  await screen.findByTestId('case-workstation');
  await waitFor(() => expect(screen.getByTestId('case-ecg-wrapper').dataset.loaded).toBe('true'));
}

function measure(tool: string, startMs: number, endMs: number) {
  fireEvent.click(screen.getByTestId(`tool-${tool}`));
  for (const timeMs of [startMs, endMs]) {
    const at = {
      clientX: strip.x + (timeMs - strip.timeStartMs) * layout.pxPerMs,
      clientY: strip.baselineY,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
    };
    fireEvent.pointerDown(screen.getByTestId('case-ecg'), at);
    fireEvent.pointerUp(screen.getByTestId('case-ecg'), at);
  }
}

beforeAll(installBrowser);
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  window.location.hash = '#/';
});

describe('stepwise protocol (T5.2)', () => {
  it(
    'fields for self-check and the conclusion in own words do not change the score',
    { timeout: 20_000 },
    async () => {
      const solve = async (selfCheck: boolean) => {
        await openCase();
        type('hr_bpm', '45');
        type('pq_ms', '126');
        if (selfCheck) {
          const steps = ['axis', 'st_t'];
          for (const step of steps)
            expect(text(`protocol-self-check-${step}`)).toContain('Самопроверка: на балл не влияет');
          for (const id of ['axis_category', 'st_t']) type(id, field(id).querySelectorAll('option')[1].value);
          fireEvent.change(screen.getByTestId('case-final-conclusion'), { target: { value: 'Мой вывод' } });
        }
        fireEvent.click(screen.getByTestId('submit-case'));
        await screen.findByTestId('results-screen');
        const score = [text('result-percentage'), /[\d,]+ из \d+ баллов/.exec(text('review-summary'))?.[0]];
        if (selfCheck) expect(text('results-screen')).toContain('Мой вывод');
        cleanup();
        return score;
      };
      const plain = await solve(false);
      expect(await solve(true)).toEqual(plain);
      expect(plain[1]).toMatch(/^20 из /);
    },
  );

  it('«Подставить» writes the measured interval as whole milliseconds and the rate as whole beats', async () => {
    await openCase();
    expect(screen.queryByRole('button', { name: /Подставить/ })).toBeNull();
    measure('pr', 2_000, 2_126.4);
    const insert = screen.getByRole('button', { name: /Подставить измерение в поле «PQ \(PR\)»/ });
    expect(insert.textContent?.replace(/\s/g, ' ')).toBe('Подставить 126 мс');
    fireEvent.click(insert);
    expect(field('pq_ms').value).toBe('126');
    // The tool measures PQ: nothing is offered for QRS and QT.
    expect(screen.queryByRole('button', { name: /в поле «QRS»/ })).toBeNull();

    measure('rr', 2_000, 3_320);
    fireEvent.click(screen.getByRole('button', { name: /Подставить измерение в поле «ЧСС»/ }));
    expect(field('hr_bpm').value).toBe('45');
    expect(field('pq_ms').value).toBe('126');
  });

  it('the quick mode asks only the tasks and is scored out of their weights', async () => {
    await openCase();
    type('hr_bpm', '45');
    fireEvent.click(screen.getByTestId('protocol-mode-quick'));
    expect(screen.queryByTestId('protocol-field-hr_bpm')).toBeNull();
    fireEvent.click(screen.getByTestId('submit-case'));
    await screen.findByTestId('results-screen');
    const weights = caseDoc.tasks.reduce((sum, task) => sum + task.weight, 0);
    expect(text('review-summary')).toContain(`0 из ${weights} баллов`);
  });
});

describe('case on a phone (T5.1)', () => {
  it('keeps the answers while the sheet is folded and unfolded, and submits from any position', async () => {
    const desktop = window.matchMedia;
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...desktop(query),
      matches: query.includes('max-width: 767.98px'),
    }));
    try {
      await openCase();
      const sheet = screen.getByTestId('case-bottom-sheet');
      const toggle = screen.getByTestId('case-panel-toggle');
      expect(sheet.dataset.position).toBe('collapsed');
      expect(toggle.textContent).toContain('шаг 1 из');
      fireEvent.click(toggle);
      const option = within(sheet).getAllByRole('checkbox')[0] as HTMLInputElement;
      type('pq_ms', '130');
      fireEvent.click(option);
      for (const position of ['collapsed', 'half', 'full', 'collapsed'] as const) {
        const key = { collapsed: 'End', half: 'ArrowUp', full: 'Home' }[position];
        fireEvent.keyDown(toggle, { key });
        expect(sheet.dataset.position).toBe(position);
        expect(field('pq_ms').value).toBe('130');
        expect(option.checked).toBe(true);
      }
      fireEvent.click(within(sheet).getByTestId('submit-case'));
      expect(await screen.findByTestId('results-screen')).toBeTruthy();
      expect(sheet.dataset.position).toBe('full');
      expect(text('results-screen')).toContain('130 мс');
    } finally {
      vi.stubGlobal('matchMedia', desktop);
    }
  });
});
