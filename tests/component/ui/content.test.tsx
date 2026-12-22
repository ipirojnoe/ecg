// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Badge, DifficultyBadge } from '../../../src/components/ui/Badge';
import { Card } from '../../../src/components/ui/Card';
import { Citation } from '../../../src/components/ui/Citation';
import { Disclosure } from '../../../src/components/ui/Disclosure';
import { Meter } from '../../../src/components/ui/Meter';
import { PageHeader } from '../../../src/components/ui/PageHeader';
import { ProgressBar } from '../../../src/components/ui/ProgressBar';
import { EmptyState, ErrorState, LoadingState, NotFoundState } from '../../../src/components/ui/StateBlock';
import type { Claim } from '../../../src/medical/schemas';

afterEach(cleanup);

const CLAIM: Claim = {
  claim_id: 'C-1',
  source_id: 's-1',
  url: 'https://example.org/paper',
  doi: '10.1/x',
  retrieved_date: '2026-12-16',
  locator: 'p. 5',
  quote: 'A quotation from the source.',
  local_source_checksum_sha256: '0'.repeat(64),
  license: 'CC BY',
  verification_status: 'source_verified_by_automation',
  expert_review_status: 'not_expert_reviewed',
  applicability_limits: 'Adults only.',
};

describe('page states', () => {
  it('loading, error with retry, empty and not found are told apart', () => {
    const onRetry = vi.fn();
    render(
      <>
        <LoadingState label="Загрузка списка" />
        <ErrorState onRetry={onRetry} />
        <EmptyState message="Пусто" />
        <NotFoundState message="Нет такой ЭКГ" href="#/practice/library" action="Открыть" />
      </>,
    );
    expect(screen.getByTestId('state-loading').textContent).toBe('Загрузка списка');
    expect(screen.getByRole('alert')).toBe(screen.getByTestId('state-error'));
    fireEvent.click(screen.getByTestId('state-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('state-empty').textContent).toBe('Пусто');
    expect(screen.getByTestId('state-not-found').querySelector('a')?.getAttribute('href')).toBe(
      '#/practice/library',
    );
  });

  it('an error without a retry has no button', () => {
    render(<ErrorState message="Ошибка" />);
    expect(screen.queryByTestId('state-retry')).toBeNull();
  });
});

describe('page header and cards', () => {
  it('renders the only h1, the way back and the tab title', () => {
    render(
      <PageHeader
        title="Фибрилляция предсердий"
        tabTitle="Тема"
        back={{ href: '#/reference', label: 'Справочник' }}
      />,
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link').getAttribute('href')).toBe('#/reference');
    expect(document.title).toBe('Тема — ЭКГ-Тренажёр');
  });

  it('a card has a second-level heading only when it is titled', () => {
    render(
      <>
        <Card title="Раздел" aside="2 из 3">
          Текст
        </Card>
        <Card>Без заголовка</Card>
      </>,
    );
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.getByText('2 из 3')).toBeTruthy();
  });
});

describe('shares and badges', () => {
  it.each([
    [42.4, '42'],
    [-5, '0'],
    [250, '100'],
  ])('a share of %d is shown as %s%%', (value, shown) => {
    render(
      <>
        <ProgressBar value={value} label="Цель" />
        <Meter value={value} label="Ритм" note="3 попытки" />
      </>,
    );
    expect(screen.getByRole('progressbar', { name: 'Цель' }).getAttribute('aria-valuenow')).toBe(shown);
    const meter = screen.getByRole('meter', { name: 'Ритм' });
    expect(meter.getAttribute('aria-valuenow')).toBe(shown);
    expect(meter.getAttribute('aria-valuetext')).toBe(`${shown}%, 3 попытки`);
  });

  it('names the difficulty in words', () => {
    render(
      <>
        <DifficultyBadge difficulty={1} />
        <Badge tone="success">зачёт</Badge>
      </>,
    );
    expect(screen.getByText('Базовый')).toBeTruthy();
    expect(screen.getByText('зачёт')).toBeTruthy();
  });
});

describe('Citation and Disclosure', () => {
  it('shows the quote, its place, the limits in their language and the missing expert review', () => {
    render(<Citation claim={CLAIM} title="Источник" testId="claim" />);
    const text = screen.getByTestId('claim').textContent;
    for (const part of [
      '«A quotation from the source.»',
      'p. 5',
      '16.12.2026',
      'DOI 10.1/x',
      'не проверено врачом',
    ])
      expect(text).toContain(part);
    expect(screen.getByText('Adults only.').getAttribute('lang')).toBe('en');
    expect(screen.getByRole('link').getAttribute('rel')).toContain('noopener');
  });

  it('never calls an unchecked quote checked', () => {
    render(
      <Citation
        claim={{ ...CLAIM, verification_status: 'pending', applicability_limits: null, doi: null }}
        title="Источник"
      />,
    );
    expect(screen.queryByText('цитата сверена автоматически')).toBeNull();
    expect(screen.getByText('цитата не сверена')).toBeTruthy();
  });

  it('a disclosure is closed at first', () => {
    render(<Disclosure summary="Подробнее">Текст</Disclosure>);
    expect(screen.getByRole('group').hasAttribute('open')).toBe(false);
  });
});
