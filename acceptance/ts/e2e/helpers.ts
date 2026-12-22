import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

export const ROOT = process.cwd();

export function readJson<T>(rel: string): T {
  return JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) as T;
}

export interface RouteSpec {
  id: string;
  example: string;
  root_testid: string;
  nav: string | null;
}
export const routesSpec = readJson<{
  routes: RouteSpec[];
  redirects: { from: string; to: string }[];
  unknown_expectations: Record<string, string>;
  primary_nav: string[];
}>('acceptance/spec/routes.json');

export interface CaseIndexEntry {
  case_id: string;
  ecg_id: string;
  dataset_id: string;
  section_titles: string[];
}
export const caseIndex = readJson<{ cases: CaseIndexEntry[] }>('public/data/cases/index.json').cases;

export interface CaseOption {
  id: string;
  label: string;
}
export interface CaseTask {
  task_id: string;
  options?: CaseOption[];
  correct_ids?: string[];
  groups?: { id: string; options: CaseOption[]; correct_ids: string[] }[];
}
export interface ClinicalContext {
  age_display: string;
  sex_display: string;
  medications?: { text: string; original: string }[];
}
export interface CaseDoc {
  case_id: string;
  tasks: CaseTask[];
  section_titles?: string[];
  normalized_diagnoses?: { taxonomy_id: string; name_ru: string }[];
  clinical_context?: ClinicalContext;
  ecg_summary: { n_leads: number };
}

export function loadCase(caseId: string): CaseDoc {
  return readJson<CaseDoc>(`public/data/cases/${caseId}.json`);
}

export function labelOf(options: CaseOption[], id: string): string {
  const found = options.find((o) => o.id === id);
  if (!found) throw new Error(`option ${id} not found`);
  return found.label;
}

const terminology = readJson<{
  internal_identifier_patterns: { id: string; pattern: string; case_sensitive?: boolean }[];
}>('acceptance/spec/terminology.json');
/** Patterns that must never appear in visible UI text outside the provenance disclosure. */
export const INTERNAL_ID_PATTERNS: { id: string; rx: RegExp }[] = terminology.internal_identifier_patterns
  .filter((p) => p.id !== 'snake-case')
  .map((p) => ({ id: p.id, rx: new RegExp(p.pattern, p.case_sensitive ? '' : 'i') }));

export const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1440, height: 900 },
  wide: { width: 1920, height: 1080 },
} as const;

export const FIXED_NOW = new Date('2026-12-17T10:00:00Z');

/** Navigate to a hash route and wait until the page root is visible and no loading state remains. */
export async function openRoute(page: Page, hash: string, rootTestId?: string): Promise<void> {
  await page.goto(`./${hash}`);
  if (rootTestId) await expect(page.getByTestId(rootTestId)).toBeVisible();
  await expect(page.getByTestId('state-loading')).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/**
 * Text of <main>, also inside closed <details>, excluding subtrees the contract allows to show technical data.
 * A detached copy has no layout, so its blocks and table cells would run together («ЗаписейPTB-XL»): a line break is
 * put around every element that is not a part of a line of text.
 */
export async function mainTextExcluding(page: Page, excludeSelectors: string[]): Promise<string> {
  return page.evaluate((selectors) => {
    const main = document.querySelector('main');
    if (!main) return '';
    const clone = main.cloneNode(true) as HTMLElement;
    const originals = main.querySelectorAll('*');
    const copies = clone.querySelectorAll('*');
    originals.forEach((node, i) => {
      if (getComputedStyle(node).display === 'inline') return;
      copies[i].before('\n');
      copies[i].after('\n');
    });
    for (const sel of selectors) clone.querySelectorAll(sel).forEach((n) => n.remove());
    clone.querySelectorAll('[hidden], [aria-hidden="true"]').forEach((n) => n.remove());
    return clone.textContent ?? '';
  }, excludeSelectors);
}

export function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

export async function hasHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
}

export async function ecgApi<T>(
  page: Page,
  viewerId: string,
  method: 'getState' | 'getMeasurement',
): Promise<T> {
  return page.evaluate(
    ([id, m]) => {
      const w = window as unknown as { __ECG_TEST_APIS__?: Record<string, Record<string, () => unknown>> };
      return w.__ECG_TEST_APIS__?.[id]?.[m]?.() as unknown;
    },
    [viewerId, method] as const,
  ) as Promise<T>;
}
