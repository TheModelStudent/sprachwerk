/**
 * The error log — "the app's brain" (SPEC §2).
 *
 * One ErrorEvent per skill tag per wrong answer. The tags come from the cloze
 * TARGET (`ClozeTarget.tests`), never from the whole sentence's `grammarTags`:
 * a sentence may exercise five things while a given gap only tests one, and
 * logging the other four would poison the weak-spot signal.
 */
import { db, type SprachwerkDB } from '../db/schema';
import type {
  DiffKind,
  ErrorEvent,
  ReviewCard,
  ReviewLogRow,
  SkillTag,
  SrsCard,
} from '../types';
import type { GradeResult } from '../engine/grader';
import type { Grade } from './fsrs';

export function buildErrorEvents(
  result: GradeResult,
  cardId: string,
  ts: number = Date.now(),
): ErrorEvent[] {
  if (result.verdict === 'correct') return [];
  const diffKind: DiffKind = result.diffKind ?? 'lexical';
  return result.skillTags.map((skillTag) => ({
    ts,
    skillTag,
    cardId,
    userAnswer: result.actual,
    correct: result.expected,
    diffKind,
  }));
}

export interface RecordReviewInput {
  card: ReviewCard;
  nextFsrs: SrsCard;
  previousState: number;
  grade: Grade;
  result: GradeResult;
  scheduledDays: number;
  elapsedDays: number;
  latencyMs?: number;
  leechThreshold: number;
  now?: Date;
}

/**
 * Single transaction: updated card, review log row, error events. Either the
 * whole review is recorded or none of it is — a half-written review would show
 * up later as a phantom error or a lost interval.
 */
export async function recordReview(
  input: RecordReviewInput,
  database: SprachwerkDB = db,
): Promise<ReviewCard> {
  const ts = (input.now ?? new Date()).getTime();
  const leech = input.nextFsrs.lapses >= input.leechThreshold;
  const updated: ReviewCard = {
    ...input.card,
    fsrs: input.nextFsrs,
    leech,
    // SPEC §3.8: a leech is auto-suspended and offered for reformulation rather
    // than fought with.
    suspended: input.card.suspended || leech,
  };

  const logRow: ReviewLogRow = {
    ts,
    cardId: input.card.id,
    skillTags: [...input.card.skillTags],
    rating: input.grade,
    verdict: input.result.verdict,
    stateBefore: input.previousState,
    stabilityAfter: input.nextFsrs.stability,
    difficultyAfter: input.nextFsrs.difficulty,
    elapsedDays: input.elapsedDays,
    scheduledDays: input.scheduledDays,
    ...(input.result.diffKind ? { diffKind: input.result.diffKind } : {}),
    ...(input.latencyMs !== undefined ? { latencyMs: input.latencyMs } : {}),
  };

  const events = buildErrorEvents(input.result, input.card.id, ts);

  await database.transaction(
    'rw',
    database.cards,
    database.reviewLog,
    database.errors,
    async () => {
      await database.cards.put(updated);
      await database.reviewLog.add(logRow);
      if (events.length > 0) await database.errors.bulkAdd(events);
    },
  );

  return updated;
}

export function startOfToday(now: Date = new Date()): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * Distinct cards seen for the first time today. Both the dashboard's "new" count
 * and the queue builder read this, so the number on the Start button is the
 * number of cards the session actually contains.
 */
export async function countIntroducedToday(
  database: SprachwerkDB = db,
  now: Date = new Date(),
): Promise<number> {
  const rows = await database.reviewLog.where('ts').aboveOrEqual(startOfToday(now)).toArray();
  return new Set(rows.filter((row) => row.stateBefore === 0).map((row) => row.cardId)).size;
}

export interface SkillStat {
  skillTag: SkillTag;
  errors: number;
  attempts: number;
  /** errors / attempts, 0 when never attempted. */
  errorRate: number;
}

/**
 * Rolling window over the error log. SPEC §2: a 14-day window decides tomorrow's
 * grammar module, the Weak Spot Gauntlet, and the weekly report.
 */
export async function skillStats(
  days = 14,
  database: SprachwerkDB = db,
  now: Date = new Date(),
): Promise<SkillStat[]> {
  const since = now.getTime() - days * 86_400_000;
  const [events, reviews, drills] = await Promise.all([
    database.errors.where('ts').aboveOrEqual(since).toArray(),
    database.reviewLog.where('ts').aboveOrEqual(since).toArray(),
    // Cognate drills are not FSRS reviews and live in their own table, but they
    // write to the same error log — so their attempts have to be counted here
    // too, or every cognate tag reads as "2 errors out of 0 attempts".
    database.drillLog.where('ts').aboveOrEqual(since).toArray(),
  ]);

  const errors = new Map<SkillTag, number>();
  for (const event of events) {
    errors.set(event.skillTag, (errors.get(event.skillTag) ?? 0) + 1);
  }

  const attempts = new Map<SkillTag, number>();
  for (const tags of [...reviews, ...drills].map((row) => row.skillTags)) {
    for (const tag of tags) {
      attempts.set(tag, (attempts.get(tag) ?? 0) + 1);
    }
  }

  const tags = new Set<SkillTag>([...errors.keys(), ...attempts.keys()]);
  return [...tags]
    .map((skillTag) => {
      const errorCount = errors.get(skillTag) ?? 0;
      const attemptCount = attempts.get(skillTag) ?? 0;
      return {
        skillTag,
        errors: errorCount,
        attempts: attemptCount,
        errorRate: attemptCount > 0 ? errorCount / attemptCount : 0,
      };
    })
    .sort((a, b) => b.errors - a.errors || b.errorRate - a.errorRate);
}

/**
 * Top failing tags. Requires a minimum number of attempts so a single unlucky
 * answer cannot become "your weakest skill".
 */
export async function topWeakSpots(
  limit = 3,
  options: { days?: number; minAttempts?: number } = {},
  database: SprachwerkDB = db,
  now: Date = new Date(),
): Promise<SkillStat[]> {
  const { days = 14, minAttempts = 3 } = options;
  const stats = await skillStats(days, database, now);
  return stats
    .filter((stat) => stat.attempts >= minAttempts && stat.errors > 0)
    .sort((a, b) => b.errorRate - a.errorRate || b.errors - a.errors)
    .slice(0, limit);
}

/** Measured retention: share of reviews of non-new cards graded above Again. */
export async function measuredRetention(
  days = 30,
  database: SprachwerkDB = db,
  now: Date = new Date(),
): Promise<{ reviews: number; retained: number; rate: number } | null> {
  const since = now.getTime() - days * 86_400_000;
  const reviews = (await database.reviewLog.where('ts').aboveOrEqual(since).toArray()).filter(
    (row) => row.stateBefore === 2, // Review state only; learning steps are not recall tests.
  );
  if (reviews.length === 0) return null;
  const retained = reviews.filter((row) => row.rating > 1).length;
  return { reviews: reviews.length, retained, rate: retained / reviews.length };
}
