// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../../src/app/App';
import { defaultProgress } from '../../src/education/progress';
import { serializeProgress } from '../../src/education/progressSave';
import { installBrowser } from './browser';

beforeAll(installBrowser);
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/settings';
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });

describe('application shell', () => {
  it('a route change moves the focus to <main>, scrolls up and renames the tab', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    render(<App />);
    await heading('Настройки');
    expect(document.title).toBe('Настройки — ЭКГ-Тренажёр');
    // The first page keeps the default focus, so Tab reaches the skip link first.
    expect(document.activeElement).toBe(document.body);

    act(() => {
      window.location.hash = '#/progress/achievements';
    });
    await heading('Достижения');
    expect(document.title).toBe('Достижения — ЭКГ-Тренажёр');
    expect(document.activeElement).toBe(screen.getByRole('main'));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
  });

  it('marks the section of a nested page as current in both navigations', async () => {
    window.location.hash = '#/progress/history';
    render(<App />);
    await heading('История результатов');
    for (const id of ['nav-item-progress', 'nav-mobile-item-progress'])
      expect(screen.getByTestId(id).getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('nav-item-home').hasAttribute('aria-current')).toBe(false);
  });

  it('the skip link focuses <main> without changing the address', async () => {
    render(<App />);
    await heading('Настройки');
    fireEvent.click(screen.getByTestId('skip-link'));
    expect(document.activeElement).toBe(screen.getByRole('main'));
    expect(window.location.hash).toBe('#/settings');
  });

  it('«Ещё» opens, closes on Esc with the focus back, and closes on a press outside', async () => {
    render(<App />);
    await heading('Настройки');
    const more = screen.getByTestId('nav-more');
    const item = () => screen.getByTestId('nav-more-item-sources').closest('ul')!;
    expect(item().hidden).toBe(true);
    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(item().hidden).toBe(false);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(item().hidden).toBe(true);
    expect(document.activeElement).toBe(more);
    fireEvent.click(more);
    fireEvent.pointerDown(document.body);
    expect(item().hidden).toBe(true);
  });

  it('the theme button changes the shown theme and stores the choice', async () => {
    render(<App />);
    await heading('Настройки');
    const before = document.documentElement.dataset.theme;
    fireEvent.click(screen.getByTestId('theme-toggle'));
    const after = document.documentElement.dataset.theme;
    expect([before, after]).toEqual(['light', 'dark']);
    expect((screen.getByTestId('theme-select') as HTMLSelectElement).value).toBe('dark');
  });

  it('an unknown address shows «not found», not the home page', async () => {
    window.location.hash = '#/no-such-page';
    render(<App />);
    expect(await screen.findByTestId('page-not-found')).toBeTruthy();
    expect(screen.queryByTestId('page-home')).toBeNull();
  });
});

describe('storage problems', () => {
  it('warns when the browser refuses to store the progress; the warning can be hidden', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    render(<App />);
    expect((await screen.findByTestId('storage-warning')).getAttribute('role')).toBe('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Скрыть' }));
    expect(screen.queryByTestId('storage-warning')).toBeNull();
  });

  it('never overwrites progress that could not be read', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<App />);
    expect(await screen.findByTestId('storage-warning')).toBeTruthy();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('keeps damaged stored progress until the user resets it; then saving resumes and the warning goes', async () => {
    const damaged = '{"version":2,"xp":';
    window.localStorage.setItem('medical-ecg-progress-v2', damaged);
    render(<App />);
    expect((await screen.findByTestId('storage-warning')).textContent).toContain('повреждён');
    // A change of the progress is not written over the damaged text either.
    fireEvent.click(screen.getByTestId('theme-toggle'));
    expect(window.localStorage.getItem('medical-ecg-progress-v2')).toBe(damaged);

    fireEvent.click(screen.getByTestId('reset-progress'));
    fireEvent.click(await screen.findByTestId('confirm-reset'));
    await waitFor(() => expect(screen.queryByTestId('storage-warning')).toBeNull());
    expect(JSON.parse(window.localStorage.getItem('medical-ecg-progress-v2')!).version).toBe(2);
  });

  it('an imported file replaces damaged stored progress and clears the warning', async () => {
    window.localStorage.setItem('medical-ecg-progress-v2', '{"version":99}');
    render(<App />);
    await screen.findByTestId('storage-warning');
    const exported = serializeProgress({ ...defaultProgress(), xp: 42 });
    const input = screen.getByTestId('import-progress') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([exported], 'progress.json')] } });
    await waitFor(() => expect(screen.queryByTestId('storage-warning')).toBeNull());
    expect(JSON.parse(window.localStorage.getItem('medical-ecg-progress-v2')!).xp).toBe(42);
  });

  it('is silent when the storage works', async () => {
    render(<App />);
    await heading('Настройки');
    await waitFor(() => expect(window.localStorage.getItem('medical-ecg-progress-v2')).toBeTruthy());
    expect(screen.queryByTestId('storage-warning')).toBeNull();
  });
});
