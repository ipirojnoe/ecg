// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CANVAS_WIDTH, computeLayout } from '../../src/ecg/layout';
import { computeScale } from '../../src/ecg/transform';
import { EcgViewer, type EcgViewerProps } from '../../src/ecg/viewer/EcgViewer';
import { RecordSchema } from '../../src/medical/schemas';
import { ProgressProvider } from '../../src/state/ProgressContext';
import { installBrowser } from './browser';

const readRecord = (id: string) =>
  RecordSchema.parse(JSON.parse(readFileSync(`public/data/ecg/records/${id}.json`, 'utf8')));
const record = readRecord('ludb-1');
/** Loaded data is cached per record, so the failure tests use records no other test opens. */
const uncached = { signal: readRecord('ludb-10'), annotations: readRecord('ludb-103') };
const layout = computeLayout({
  recordLeads: record.leads,
  selectedLead: 'all',
  scale: computeScale({ speedMmPerSec: 25, gainMmPerMv: 10, zoom: 1 }),
  viewStartMs: 0,
  durationMs: record.duration_seconds * 1000,
});
const strip = layout.rhythmStripe!;

const ui = (props: Partial<EcgViewerProps> = {}) => (
  <ProgressProvider>
    <EcgViewer record={record} testId="ecg" {...props} />
  </ProgressProvider>
);
const loaded = () => waitFor(() => expect(screen.getByTestId('ecg-wrapper').dataset.loaded).toBe('true'));
const canvas = () => screen.getByTestId('ecg');
const plain = (id: string) => (screen.getByTestId(id).textContent ?? '').replace(/\s/g, ' ');

/** Position on the rhythm strip: the canvas of jsdom starts at 0, 0 and is not scaled. */
const at = (timeMs: number) => ({ clientX: strip.x + timeMs * layout.pxPerMs, clientY: strip.baselineY });
const down = (timeMs: number, pointerId = 1, pointerType = 'mouse') =>
  fireEvent.pointerDown(canvas(), { ...at(timeMs), pointerId, pointerType, button: 0 });
const move = (timeMs: number, pointerId = 1, pointerType = 'mouse') =>
  fireEvent.pointerMove(canvas(), { ...at(timeMs), pointerId, pointerType });
const up = (timeMs: number, pointerId = 1, pointerType = 'mouse') =>
  fireEvent.pointerUp(canvas(), { ...at(timeMs), pointerId, pointerType });
const click = (timeMs: number) => {
  down(timeMs);
  up(timeMs);
};

beforeAll(installBrowser);
beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('ECG viewer', () => {
  it('measures with the mouse; a drag in a measuring tool places no point', async () => {
    render(ui());
    await loaded();
    fireEvent.click(screen.getByTestId('tool-rr'));
    down(3_000);
    move(4_000);
    up(4_000);
    click(1_000);
    expect(screen.getByText('Выберите вторую точку')).toBeTruthy();
    click(1_800);
    expect(plain('measurement-result')).toBe('RR = 800 мс (ЧСС 75,0 уд/мин)');
    expect(plain('ecg-announcer')).toBe(plain('measurement-result'));

    // The second handle is taken within reach and dragged.
    down(1_800);
    move(2_000);
    up(2_000);
    expect(plain('measurement-result')).toContain('RR = 1 000 мс');
    fireEvent.click(screen.getByTestId('clear-caliper'));
    expect(screen.queryByTestId('measurement-result')).toBeNull();
  });

  it('shows the loupe under a finger; the end of a pinch places no point', async () => {
    render(ui());
    await loaded();
    fireEvent.click(screen.getByTestId('tool-ruler'));
    down(1_000, 1, 'touch');
    expect(screen.getByTestId('ecg-loupe')).toBeTruthy();
    down(2_000, 2, 'touch');
    expect(screen.queryByTestId('ecg-loupe')).toBeNull();
    move(3_000, 2, 'touch');
    expect(plain('view-status')).toContain('масштаб 2,00×');
    up(3_000, 2, 'touch');
    up(1_000, 1, 'touch');
    expect(screen.queryByText('Выберите вторую точку')).toBeNull();

    down(1_000, 3, 'touch');
    fireEvent.pointerCancel(canvas(), { pointerId: 3, pointerType: 'touch' });
    expect(screen.queryByTestId('ecg-loupe')).toBeNull();
    expect(screen.queryByText('Выберите вторую точку')).toBeNull();
  });

  it('pans with a drag once the record is longer than the window', async () => {
    render(ui());
    await loaded();
    expect(screen.queryByTestId('time-scrubber')).toBeNull();
    fireEvent.click(screen.getByTestId('speed-50'));
    expect(screen.getByTestId('time-scrubber')).toBeTruthy();
    down(2_000);
    move(1_000);
    up(1_000);
    // 100 px at 50 mm/s are 500 ms.
    expect(plain('view-status')).toContain('окно 0,50–5,50 с');
    fireEvent.change(screen.getByTestId('time-scrubber'), { target: { value: '2000' } });
    expect(plain('view-status')).toContain('окно 2,00–7,00 с');
  });

  it('measures with the keyboard and leaves browser shortcuts alone', async () => {
    render(ui({ recommendedLead: 'ii' }));
    await loaded();
    expect(plain('ecg-recommended-lead')).toContain('отведение II');
    fireEvent.click(screen.getByTestId('tool-qt'));
    fireEvent.keyDown(canvas(), { key: 'Enter' });
    expect(plain('ecg-announcer')).toContain('Первая точка: отведение II');
    for (let i = 0; i < 10; i += 1) fireEvent.keyDown(canvas(), { key: 'ArrowRight' });
    fireEvent.keyDown(canvas(), { key: ' ' });
    expect(plain('measurement-result')).toBe('QT = 400 мс');
    expect(fireEvent.keyDown(canvas(), { key: '+', ctrlKey: true })).toBe(true);
    expect(plain('view-status')).toContain('масштаб 1,00×');
    expect(fireEvent.keyDown(canvas(), { key: 'Tab' })).toBe(true);
    expect(fireEvent.keyDown(canvas(), { key: '+' })).toBe(false);
    expect(plain('view-status')).toContain('масштаб 1,50×');
  });

  it('lists markers and deletes them', async () => {
    render(ui());
    await loaded();
    fireEvent.click(screen.getByTestId('tool-marker'));
    click(500);
    click(900);
    expect(screen.getAllByTestId('marker-item')).toHaveLength(2);
    expect(plain('marker-list')).toContain('Метка 1: II, 500 мс');
    fireEvent.click(screen.getByTestId('delete-marker-m1'));
    expect(screen.getAllByTestId('marker-item')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('clear-markers'));
    expect(screen.queryByTestId('marker-item')).toBeNull();
  });

  it('the comparison view has no measuring tools', async () => {
    render(ui({ compact: true }));
    await loaded();
    expect(screen.queryByTestId('tool-rr')).toBeNull();
    expect(screen.queryByTestId('marker-list')).toBeNull();
    fireEvent.click(screen.getByTestId('ecg-help-toggle'));
    expect(screen.getByTestId('ecg-keyboard-help')).toBeTruthy();
  });

  it('a failed signal can be loaded again', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementationOnce(async () => new Response('', { status: 500 }));
    render(ui({ record: uncached.signal }));
    fireEvent.click(await screen.findByTestId('ecg-retry'));
    await loaded();
    expect(screen.queryByTestId('ecg-error')).toBeNull();
  });

  it('failed annotations can be loaded again and the message disappears', async () => {
    render(ui({ record: uncached.annotations }));
    await loaded();
    vi.mocked(fetch).mockImplementationOnce(async () => new Response('', { status: 500 }));
    fireEvent.click(screen.getByTestId('annotations-toggle'));
    fireEvent.click(await screen.findByTestId('annotations-retry'));
    await waitFor(() => expect(screen.queryByTestId('annotations-error')).toBeNull());
  });

  it('the annotations button works during the review; a new attempt starts without annotations', async () => {
    const view = render(ui({ revealAnswers: true }));
    await loaded();
    const toggle = () => screen.getByTestId('annotations-toggle').getAttribute('aria-pressed');
    expect(toggle()).toBe('true');
    fireEvent.click(screen.getByTestId('annotations-toggle'));
    expect(toggle()).toBe('false');
    fireEvent.click(screen.getByTestId('annotations-toggle'));
    fireEvent.click(screen.getByTestId('annotations-toggle'));
    view.rerender(ui({ revealAnswers: false }));
    expect(toggle()).toBe('false');
    view.rerender(ui({ revealAnswers: true }));
    expect(toggle()).toBe('true');
  });

  it('lead lists only where there is a choice; a short record ends where it ends', async () => {
    const { unmount } = render(ui());
    await loaded();
    expect(screen.getByTestId('ecg-layout-select')).toBeTruthy();
    expect(screen.getByTestId('lead-select')).toBeTruthy();
    unmount();
    const twoLeads = render(ui({ record: readRecord('mitbih-108') }));
    await loaded();
    expect(screen.queryByTestId('ecg-layout-select')).toBeNull();
    expect(screen.getByTestId('lead-select')).toBeTruthy();
    twoLeads.unmount();
    // A 2.9 s fragment with one unnamed lead: nothing to choose, the status names the lead and the real end.
    render(ui({ record: readRecord('ecgfrag-418c-vttpd-431s') }));
    await loaded();
    expect(screen.queryByTestId('ecg-layout-select')).toBeNull();
    expect(screen.queryByTestId('lead-select')).toBeNull();
    const status = plain('view-status');
    expect(status).toContain('Отведение не указано');
    expect(status).toContain('окно 0,00–2,88 с');
    expect(status).not.toContain('col 1');
  });

  it('the test API exists only in builds for browser tests', async () => {
    const host = window as unknown as {
      __ECG_TEST_APIS__?: Record<
        string,
        { getState: () => { layout: { width: number } }; getMeasurement: () => unknown }
      >;
    };
    const ordinary = render(ui());
    await loaded();
    expect(host.__ECG_TEST_APIS__).toBeUndefined();
    ordinary.unmount();

    vi.stubEnv('VITE_E2E', '1');
    const { unmount } = render(ui());
    await loaded();
    expect(host.__ECG_TEST_APIS__?.ecg.getState().layout.width).toBe(CANVAS_WIDTH);
    expect(host.__ECG_TEST_APIS__?.ecg.getMeasurement()).toBeNull();
    unmount();
    expect(host.__ECG_TEST_APIS__).toEqual({});
  });
});
