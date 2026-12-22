import type { ProgressState, SessionResult } from './schema';

export type {
  ProgressV1,
  ProgressState,
  SessionResult,
  CaseAnswers,
  SolvedCase,
  ActiveSession,
  ReviewItem,
} from './schema';
export type ThemeSetting = ProgressState['settings']['theme'];
export type GameModeId = Exclude<SessionResult['mode'], 'lesson' | 'single'>;

/** Settings that version 1 did not have (D-21). */
export const NEW_SETTINGS_V2 = { interpretationMode: 'stepwise', dailyGoal: 3 } as const;

export function defaultProgress(): ProgressState {
  return {
    version: 2,
    xp: 0,
    streak: { current: 0, best: 0, lastActiveDate: null },
    completedModules: [],
    moduleQuizzes: {},
    cases: {},
    taskStats: {},
    mastery: {},
    review: {},
    daily: {},
    achievements: {},
    datasetsPracticed: [],
    sessions: [],
    settings: {
      theme: 'system',
      defaultSpeed: 25,
      defaultGain: 10,
      reduceMotion: false,
      screenCalibrationPxPerMm: null,
      ...NEW_SETTINGS_V2,
    },
    protocolStats: {},
    dailyLog: {},
    activeSession: null,
    quizDrafts: {},
  };
}
