/**
 * The only module in the app that imports `ts-fsrs`.
 *
 * Everything else talks to `Scheduler` and `SrsCard`, so swapping the scheduler
 * (SM-2, a different FSRS build, an optimised parameter set) means rewriting
 * this file and nothing else. Do not leak ts-fsrs types past this boundary.
 */
import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card as FSRSCard,
  type FSRSParameters,
  type Grade as FSRSGrade,
  type ReviewLog,
} from 'ts-fsrs';
import type { SrsCard } from '../types';

export type { SrsCard };

/** 1-4, matching the keyboard grades in SPEC §1. */
export type Grade = 1 | 2 | 3 | 4;

export const GRADES: readonly Grade[] = [1, 2, 3, 4];

export const GRADE_LABELS: Record<Grade, string> = {
  1: 'Again',
  2: 'Hard',
  3: 'Good',
  4: 'Easy',
};

const GRADE_TO_RATING: Record<Grade, FSRSGrade> = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
};

export const CARD_STATE = {
  New: State.New,
  Learning: State.Learning,
  Review: State.Review,
  Relearning: State.Relearning,
} as const;

/** FSRS is only meaningful in this band; outside it the maths degrades. */
export const MIN_RETENTION = 0.7;
export const MAX_RETENTION = 0.99;

export interface SchedulerOptions {
  /** Desired retention. SPEC §3.8 default 0.90. */
  retention: number;
  maximumInterval?: number;
  enableFuzz?: boolean;
}

export interface SchedulePreview {
  grade: Grade;
  label: string;
  due: Date;
  /** Fractional days until due. Sub-day intervals are normal in learning steps. */
  intervalDays: number;
  /** "10m", "1d", "3.2mo" */
  intervalLabel: string;
}

export interface ApplyResult {
  card: SrsCard;
  log: ReviewLog;
  intervalDays: number;
}

export interface Scheduler {
  readonly parameters: FSRSParameters;
  readonly retention: number;
  newCard(now?: Date): SrsCard;
  preview(card: SrsCard, now?: Date): SchedulePreview[];
  apply(card: SrsCard, grade: Grade, now?: Date): ApplyResult;
  /** Probability of recall right now, 0..1. */
  retrievability(card: SrsCard, now?: Date): number;
  isDue(card: SrsCard, now?: Date): boolean;
}

export function clampRetention(value: number): number {
  if (!Number.isFinite(value)) return 0.9;
  return Math.min(MAX_RETENTION, Math.max(MIN_RETENTION, value));
}

export function createScheduler(options: SchedulerOptions): Scheduler {
  const retention = clampRetention(options.retention);
  const parameters = generatorParameters({
    request_retention: retention,
    maximum_interval: options.maximumInterval ?? 36500,
    enable_fuzz: options.enableFuzz ?? true,
  });
  const engine = fsrs(parameters);

  return {
    parameters,
    retention,

    newCard(now = new Date()): SrsCard {
      return createEmptyCard(now);
    },

    preview(card: SrsCard, now = new Date()): SchedulePreview[] {
      return GRADES.map((grade) => {
        const { card: next } = engine.next(card as FSRSCard, now, GRADE_TO_RATING[grade]);
        const intervalDays = daysBetween(now, next.due);
        return {
          grade,
          label: GRADE_LABELS[grade],
          due: next.due,
          intervalDays,
          intervalLabel: formatInterval(intervalDays),
        };
      });
    },

    apply(card: SrsCard, grade: Grade, now = new Date()): ApplyResult {
      const { card: next, log } = engine.next(card as FSRSCard, now, GRADE_TO_RATING[grade]);
      return { card: next, log, intervalDays: daysBetween(now, next.due) };
    },

    retrievability(card: SrsCard, now = new Date()): number {
      if (card.state === State.New) return 0;
      return engine.get_retrievability(card as FSRSCard, now, false);
    },

    isDue(card: SrsCard, now = new Date()): boolean {
      return card.due.getTime() <= now.getTime();
    },
  };
}

export function daysBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / 86_400_000;
}

export function formatInterval(days: number): string {
  if (!Number.isFinite(days)) return '—';
  const minutes = days * 24 * 60;
  // Rounding before the comparison: 1/24/60 days is 0.9999… minutes in floating
  // point, and a one-minute learning step must not render as "<1m".
  if (Math.round(minutes) < 1) return '<1m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  if (days < 1) return `${Math.round(minutes / 60)}h`;
  if (days < 30) return `${round1(days)}d`;
  if (days < 365) return `${round1(days / 30.4)}mo`;
  return `${round1(days / 365)}y`;
}

function round1(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** True once the card has lapsed enough times to be a leech (SPEC §3.8). */
export function isLeech(card: SrsCard, threshold: number): boolean {
  return card.lapses >= threshold;
}
