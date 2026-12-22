/** Shape of the stored progress. Only reading a saved or imported file needs it, so the first page goes without. */
import { z } from 'zod';
import { isValidIsoDate } from './dates';
import { MAX_DAILY_GOAL } from './limits';

const IsoDateSchema = z.string().refine(isValidIsoDate, { message: 'Некорректная календарная дата' });
const Count = z.number().int().min(0);

const SessionSchema = z.strictObject({
  id: z.string(),
  mode: z.enum(['campaign', 'shift', 'detective', 'free', 'review', 'exam', 'daily', 'lesson', 'single']),
  date: IsoDateSchema,
  caseIds: z.array(z.string()),
  score: z.number(),
  maxScore: z.number(),
  percentage: z.number(),
  passed: z.boolean(),
});

const ReviewItemSchema = z.strictObject({
  taskId: z.string(),
  caseId: z.string(),
  dueDate: IsoDateSchema,
  intervalDays: z.number().min(0),
  ease: z.number().min(1),
  repetitions: Count,
  lapses: Count,
  lastReviewedDate: IsoDateSchema.nullable(),
});

const settingsV1 = {
  theme: z.enum(['light', 'dark', 'system']),
  defaultSpeed: z.union([z.literal(25), z.literal(50)]),
  defaultGain: z.union([z.literal(5), z.literal(10), z.literal(20)]),
  reduceMotion: z.boolean(),
  screenCalibrationPxPerMm: z.number().min(1).max(20).nullable().optional(),
};

const progressV1 = {
  xp: Count,
  streak: z.strictObject({ current: Count, best: Count, lastActiveDate: IsoDateSchema.nullable() }),
  completedModules: z.array(z.string()),
  moduleQuizzes: z.record(
    z.string(),
    z.strictObject({
      bestPercentage: z.number(),
      lastPercentage: z.number(),
      attempts: Count,
      completed: z.boolean(),
      lastAt: z.string(),
    }),
  ),
  cases: z.record(
    z.string(),
    z.strictObject({
      attempts: Count,
      bestScore: z.number(),
      lastScore: z.number(),
      passed: z.boolean(),
      lastMode: z.string(),
      lastAt: z.string(),
    }),
  ),
  taskStats: z.record(
    z.string(),
    z.strictObject({ attempts: Count, bestScore: z.number(), lastScore: z.number(), lastAt: z.string() }),
  ),
  mastery: z.record(
    z.string(),
    z.strictObject({ attempts: Count, weightedPoints: z.number(), maxPoints: z.number() }),
  ),
  review: z.record(z.string(), ReviewItemSchema),
  daily: z.record(
    z.string(),
    z.strictObject({ completed: z.boolean(), score: z.number(), percentage: z.number() }),
  ),
  achievements: z.record(z.string(), z.string()),
  datasetsPracticed: z.array(z.string()),
  sessions: z.array(SessionSchema),
};

const CaseAnswersSchema = z.strictObject({
  tasks: z.record(
    z.string(),
    z.strictObject({
      selected: z.array(z.string()).optional(),
      groups: z.record(z.string(), z.array(z.string())).optional(),
      numeric: z.union([z.string(), z.number()]).nullable().optional(),
    }),
  ),
  /** Absent in the quick mode. */
  protocol: z
    .record(
      z.string(),
      z.strictObject({
        selected: z.string().nullable().optional(),
        numeric: z.union([z.string(), z.number()]).nullable().optional(),
        text: z.string().optional(),
      }),
    )
    .nullable(),
});

const SolvedCaseSchema = z.strictObject({
  caseId: z.string(),
  score: z.number(),
  maxScore: z.number(),
  percentage: z.number(),
  passed: z.boolean(),
  /** Kept to show the review again after the session. */
  answers: CaseAnswersSchema,
});

const ActiveSessionSchema = z.strictObject({
  mode: z.enum(['shift', 'exam', 'daily', 'review']),
  date: IsoDateSchema,
  caseIds: z.array(z.string()).min(1),
  solved: z.array(SolvedCaseSchema),
});

export const ProgressV1Schema = z.strictObject({
  version: z.literal(1),
  ...progressV1,
  settings: z.strictObject(settingsV1),
});

export const ProgressV2Schema = z.strictObject({
  version: z.literal(2),
  ...progressV1,
  settings: z.strictObject({
    ...settingsV1,
    interpretationMode: z.enum(['stepwise', 'quick']),
    dailyGoal: z.number().int().min(1).max(MAX_DAILY_GOAL),
  }),
  /** Accuracy of measurements by protocol field: the average error is `absoluteErrorSum / attempts`. */
  protocolStats: z.record(
    z.string(),
    z.strictObject({ attempts: Count, absoluteErrorSum: z.number().min(0) }),
  ),
  /** Different cases solved on each day. */
  dailyLog: z.record(IsoDateSchema, Count),
  /** Session of several cases that was left before its end. */
  activeSession: ActiveSessionSchema.nullable(),
  /** Given answers of lesson quizzes that are not finished yet: module -> question -> options. */
  quizDrafts: z.record(z.string(), z.record(z.string(), z.array(z.string()))),
});

export type ProgressV1 = z.infer<typeof ProgressV1Schema>;
export type ProgressState = z.infer<typeof ProgressV2Schema>;
export type SessionResult = z.infer<typeof SessionSchema>;
export type CaseAnswers = z.infer<typeof CaseAnswersSchema>;
export type SolvedCase = z.infer<typeof SolvedCaseSchema>;
export type ActiveSession = z.infer<typeof ActiveSessionSchema>;
export type ReviewItem = z.infer<typeof ReviewItemSchema>;
