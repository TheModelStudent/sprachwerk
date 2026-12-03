/**
 * The weekly report (SPEC §3.9).
 *
 * Every number here is MEASURED. There is no estimate that is not derived from
 * something the learner actually did, and where a figure rests on an assumption
 * the report says so on the card rather than in a footnote. The whole app has
 * been built on that rule and the diagnostics screen is where breaking it would
 * be most tempting and most damaging: a CEFR estimate that flatters you is
 * worse than no estimate, because you will plan around it.
 *
 * The single recommendation is deliberate. A list of five things to work on is a
 * list of five things not done.
 */
import { db, type SprachwerkDB } from '../db/schema';
import { measuredRetention, skillStats, type SkillStat } from './errorLog';
import { SENTENCE_TAGS, type Cefr, type SkillTag } from '../types';

export const WEEK_MS = 7 * 86_400_000;

export interface HeatCell {
  skillTag: SkillTag;
  attempts: number;
  errors: number;
  /** 0..1, higher is better. Null when never attempted — grey, not green. */
  accuracy: number | null;
}

export interface CefrEstimate {
  level: Cefr;
  /** How far into the level, 0..1. */
  progress: number;
  knownLexemes: number;
  /** Share of testable skill tags at or above the mastery threshold. */
  skillMastery: number;
  /** Why the estimate is what it is, and what it is not. */
  caveat: string;
}

export interface Recommendation {
  headline: string;
  detail: string;
  route: string;
  cta: string;
}

export interface WeeklyReport {
  from: number;
  to: number;
  retention: { reviews: number; retained: number; rate: number } | null;
  reviewsThisWeek: number;
  minutesThisWeek: number;
  newLexemes: number;
  totalKnownLexemes: number;
  writtenWords: number;
  speakingTakes: number;
  heat: HeatCell[];
  cefr: CefrEstimate;
  recommendation: Recommendation;
  /** True when there is too little data for any of this to mean much. */
  thin: boolean;
}

/** Attempts below this and a percentage is noise rather than a measurement. */
export const MIN_ATTEMPTS_FOR_HEAT = 4;
export const MASTERY_ACCURACY = 0.8;

/**
 * Known-lexeme counts that a CEFR level roughly corresponds to. These are the
 * conventional teaching figures, not corpus measurements, and the estimate says
 * so — the same honesty the gender-rule reliability numbers get.
 */
const LEVEL_LEXEMES: Record<Cefr, number> = { A1: 500, A2: 1_000, B1: 2_000, B2: 4_000 };
const LEVELS: readonly Cefr[] = ['A1', 'A2', 'B1', 'B2'];

export function estimateCefr(knownLexemes: number, skillMastery: number): CefrEstimate {
  // Vocabulary sets the ceiling and skill mastery decides how far into the band
  // you are. Both have to move: 4,000 words with no case control is not B2, and
  // perfect grammar over 600 words is not either.
  let level: Cefr = 'A1';
  for (const candidate of LEVELS) {
    if (knownLexemes >= LEVEL_LEXEMES[candidate] * 0.75) level = candidate;
  }

  const floor = LEVEL_LEXEMES[level];
  const nextIndex = LEVELS.indexOf(level) + 1;
  const ceiling = nextIndex < LEVELS.length ? LEVEL_LEXEMES[LEVELS[nextIndex]!] : floor * 1.5;
  const vocabProgress = Math.max(0, Math.min(1, (knownLexemes - floor * 0.75) / (ceiling - floor * 0.75)));

  // The lower of the two, because a level is only as strong as its weaker half.
  const progress = Math.min(vocabProgress, skillMastery);

  return {
    level,
    progress,
    knownLexemes,
    skillMastery,
    caveat:
      'Derived from how many lexemes you have marked known and how many skill tags you are above 80% on. The lexeme thresholds are conventional teaching figures, not corpus measurements, and this app can only count words it ships — it is a floor, not a certificate.',
  };
}

/**
 * Exactly one recommendation, chosen by the largest measured gap.
 *
 * The order of the checks is the order of the damage: a broken card you keep
 * fighting wastes more time than a weak skill, and a weak skill wastes more than
 * a thin habit.
 */
function chooseRecommendation(input: {
  leeches: number;
  worst: SkillStat | undefined;
  retention: { rate: number } | null;
  reviewsThisWeek: number;
  writtenWords: number;
  newLexemes: number;
}): Recommendation {
  if (input.leeches >= 3) {
    return {
      headline: `Clear the ${input.leeches} cards you keep failing`,
      detail:
        'These are suspended and waiting for a decision. Each one is a sentence that has stopped teaching you anything — swap them for different sentences testing the same skill and the backlog stops feeling heavier than it is.',
      route: '/produce',
      cta: 'Open the leech clinic',
    };
  }

  if (input.retention && input.retention.rate < 0.8 && input.reviewsThisWeek >= 20) {
    return {
      headline: 'Your recall is running below the target',
      detail: `You retained ${Math.round(input.retention.rate * 100)}% of reviews against a 90% target. That usually means new cards are arriving faster than they are sticking. Drop the daily new limit for a week and let the backlog settle before adding more.`,
      route: '/settings',
      cta: 'Lower the new-card limit',
    };
  }

  if (input.worst && input.worst.attempts >= MIN_ATTEMPTS_FOR_HEAT) {
    return {
      headline: `Spend this week on ${input.worst.skillTag}`,
      detail: `${input.worst.errors} errors in ${input.worst.attempts} attempts — your widest measured gap. The Gauntlet draws only from your worst three, so fifteen cards there is worth more than an hour spread thin.`,
      route: '/review?gauntlet=1',
      cta: 'Run the Gauntlet',
    };
  }

  if (input.reviewsThisWeek < 50) {
    return {
      headline: 'The engine needs more input to be useful',
      detail: `Only ${input.reviewsThisWeek} reviews this week. Every number on this page is measured rather than assumed, which means a thin week produces a thin report. The daily block is the cheapest way to fix that.`,
      route: '/',
      cta: 'Start today’s block',
    };
  }

  if (input.writtenWords < 200) {
    return {
      headline: 'Write something this week',
      detail:
        'Recognition is running well ahead of production. Free Write is the only place you have to assemble German from nothing, and it is where B1 turns into B2.',
      route: '/produce/write',
      cta: 'Open Free Write',
    };
  }

  if (input.newLexemes < 20) {
    return {
      headline: 'Read more and mine what you meet',
      detail: `Only ${input.newLexemes} new words this week. The Reader sorts texts by how much of them you already know, so the one at the top is the one that will teach you the most per minute.`,
      route: '/read',
      cta: 'Pick a text',
    };
  }

  return {
    headline: 'Keep going — nothing needs fixing',
    detail:
      'Retention is on target, no skill is badly behind, and both input and output are moving. The best thing you can do this week is the same thing again.',
    route: '/',
    cta: 'Start today’s block',
  };
}

export async function buildWeeklyReport(
  database: SprachwerkDB = db,
  now: Date = new Date(),
): Promise<WeeklyReport> {
  const to = now.getTime();
  const from = to - WEEK_MS;

  const [stats, retention, reviews, lexemes, writings, takes, cards] = await Promise.all([
    skillStats(7, database, now),
    measuredRetention(30, database, now),
    database.reviewLog.where('ts').aboveOrEqual(from).toArray(),
    database.lexemeState.toArray(),
    database.writings.where('ts').aboveOrEqual(from).toArray(),
    database.speakingTakes.where('ts').aboveOrEqual(from).toArray(),
    database.cards.toArray(),
  ]);

  const byTag = new Map(stats.map((stat) => [stat.skillTag, stat]));
  const heat: HeatCell[] = SENTENCE_TAGS.map((skillTag) => {
    const stat = byTag.get(skillTag);
    const attempts = stat?.attempts ?? 0;
    return {
      skillTag,
      attempts,
      errors: stat?.errors ?? 0,
      // Below the floor the cell is grey, not green: an untested skill is
      // unknown, and colouring it as good would be an invention.
      accuracy:
        attempts >= MIN_ATTEMPTS_FOR_HEAT ? Math.max(0, 1 - (stat?.errors ?? 0) / attempts) : null,
    };
  });

  const measured = heat.filter((cell) => cell.accuracy !== null);
  const skillMastery =
    measured.length > 0
      ? measured.filter((cell) => (cell.accuracy ?? 0) >= MASTERY_ACCURACY).length / measured.length
      : 0;

  // 'learning' does not count as known here, unlike in the coverage meter: this
  // is a claim about what you have, not about what will not stop you reading.
  const known = lexemes.filter((row) => row.state === 'known');
  const newLexemes = known.filter((row) => row.ts >= from && row.source !== 'baseline').length;

  const worst = stats
    .filter((stat) => stat.attempts >= MIN_ATTEMPTS_FOR_HEAT && stat.errors > 0)
    .sort((a, b) => b.errorRate - a.errorRate)[0];

  const writtenWords = writings.reduce((sum, entry) => sum + entry.wordCount, 0);
  const leeches = cards.filter((card) => card.leech && card.suspended).length;
  const minutesThisWeek = Math.round(
    reviews.reduce((sum, row) => sum + (row.latencyMs ?? 8_000), 0) / 60_000,
  );

  return {
    from,
    to,
    retention,
    reviewsThisWeek: reviews.length,
    minutesThisWeek,
    newLexemes,
    totalKnownLexemes: known.length,
    writtenWords,
    speakingTakes: takes.length,
    heat,
    cefr: estimateCefr(known.length, skillMastery),
    recommendation: chooseRecommendation({
      leeches,
      worst,
      retention,
      reviewsThisWeek: reviews.length,
      writtenWords,
      newLexemes,
    }),
    thin: reviews.length < 20,
  };
}

// ---------------------------------------------------------------------------
// Export reminder (SPEC §1: never trap the learner's data)
// ---------------------------------------------------------------------------

export const EXPORT_REMINDER_DAYS = 7;

export interface ExportReminder {
  due: boolean;
  daysSince: number | null;
}

/**
 * All progress lives in one browser's IndexedDB, which a cleared cache erases
 * without warning. A weekly nudge is the cheapest possible insurance, and it is
 * measured from the last export rather than shown on a timer so it disappears
 * as soon as it has been acted on.
 */
export function exportReminder(
  lastExportAt: number | null,
  now: Date = new Date(),
): ExportReminder {
  if (lastExportAt === null) return { due: true, daysSince: null };
  const daysSince = Math.floor((now.getTime() - lastExportAt) / 86_400_000);
  return { due: daysSince >= EXPORT_REMINDER_DAYS, daysSince };
}
