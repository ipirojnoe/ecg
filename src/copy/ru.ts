/**
 * All Russian texts of the interface. Pages import `ru`; the shell and the UI kit import their own file from `ru/`, so
 * the first download does not carry the texts of every page. Numbers inside the texts go through `format.ts`.
 */
import { caseView, protocol, recordFacts, review } from './ru/case';
import { citation, common, notFound } from './ru/common';
import { ecg } from './ru/ecg';
import { caseRow, example, home, learn, lesson } from './ru/learn';
import { compare, library, practice, session } from './ru/practice';
import { achievements, history, progress } from './ru/progress';
import { reference, sources, topic } from './ru/reference';
import { about, calibration, settings } from './ru/settings';
import { shell } from './ru/shell';

export const ru = {
  common,
  notFound,
  citation,
  shell,
  home,
  caseRow,
  example,
  learn,
  lesson,
  practice,
  library,
  session,
  compare,
  caseView,
  recordFacts,
  protocol,
  review,
  ecg,
  reference,
  topic,
  sources,
  progress,
  history,
  achievements,
  settings,
  calibration,
  about,
} as const;
