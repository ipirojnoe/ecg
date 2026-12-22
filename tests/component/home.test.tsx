// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { App } from '../../src/app/App';
import { defaultProgress, todayIso, type ProgressState } from '../../src/education/progress';
import { installBrowser } from './browser';

beforeAll(installBrowser);

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const openHome = async (progress: Partial<ProgressState> = {}) => {
  const state: ProgressState = { ...defaultProgress(), ...progress };
  window.localStorage.setItem('medical-ecg-progress-v2', JSON.stringify(state));
  window.location.hash = '#/';
  render(<App />);
  return within(await screen.findByTestId('home-continue'));
};

const solvedCase = { attempts: 1, bestScore: 100, lastScore: 100, passed: true } as const;

describe('home page', () => {
  it('starts a new student with the first module and explains the trainer', async () => {
    const step = await openHome();
    const link = await step.findByRole('link', { name: 'Начать с модуля 1' });
    expect(link.getAttribute('href')).toBe('#/learn/L1-M1');
    expect(screen.getByRole('heading', { name: 'О тренажёре' })).toBeTruthy();
  });

  it('continues with the next module of the program', async () => {
    const step = await openHome({ xp: 50, completedModules: ['L1-M1'] });
    const link = await step.findByRole('link', { name: 'Продолжить' });
    expect(link.getAttribute('href')).toBe('#/learn/L1-M2');
    expect(screen.queryByRole('heading', { name: 'О тренажёре' })).toBeNull();
  });

  it('continues the quiz that was left', async () => {
    const step = await openHome({ xp: 50, quizDrafts: { 'L2-M1': { 'L2-M1-Q1': ['a'] } } });
    const link = await step.findByRole('link', { name: 'Продолжить' });
    expect(link.getAttribute('href')).toBe('#/learn/L2-M1');
  });

  it('continues the unfinished session before anything else', async () => {
    const step = await openHome({
      xp: 50,
      quizDrafts: { 'L2-M1': { 'L2-M1-Q1': ['a'] } },
      activeSession: {
        mode: 'exam',
        date: todayIso(),
        caseIds: ['case-ptbxl-3', 'case-ludb-1', 'case-ptbxl-12'],
        solved: [
          {
            caseId: 'case-ptbxl-3',
            score: 100,
            maxScore: 100,
            percentage: 100,
            passed: true,
            answers: { tasks: {}, protocol: null },
          },
        ],
      },
    });
    const link = await step.findByRole('link', { name: 'Продолжить' });
    expect(link.getAttribute('href')).toBe('#/practice/exam');
  });

  it('recommends the weakest sections with the practice on them', async () => {
    const mastered = (weightedPoints: number) => ({ weightedPoints, maxPoints: 100, attempts: 3 });
    await openHome({
      xp: 50,
      mastery: { I: mastered(90), VIII: mastered(20) },
      cases: { 'case-ptbxl-3': { ...solvedCase, lastMode: 'free', lastAt: '2026-12-19' } },
    });
    const links = within(await screen.findByTestId('home-recommendations')).getAllByRole('link', {
      name: /Практика по теме/,
    });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '#/practice/library?section=VIII',
      '#/practice/library?section=I',
    ]);
  });
});
