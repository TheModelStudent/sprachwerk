/**
 * Drill history for the Cognate Bridge, plus the two things it computes:
 * per-rule mastery and the Cognate Estimator.
 *
 * A note on the estimator, because it is the easy place to lie. The honest
 * question is "how many words can I now decode WITHOUT having studied them?",
 * and the only defensible answer is a count of real words that satisfy both
 * halves of that sentence: their rule is one you have demonstrably mastered,
 * and you have never been shown them in a drill. No multiplier, no assumed
 * vocabulary size, no extrapolation from a hand-built sample to the language as
 * a whole. See ARCHITECTURE.md for what it would take to widen the denominator.
 */
import { db, type SprachwerkDB } from '../db/schema';
import type {
  CognatePair,
  CognateRuleId,
  DrillAttempt,
  ErrorEvent,
  SkillTag,
} from '../types';
import { COGNATE_RULE_IDS } from '../types';

/** SkillTag for a rule id. `cognate.t-s` etc. */
export function ruleTag(rule: CognateRuleId): SkillTag {
  return `cognate.${rule}` as SkillTag;
}

export const FALSE_FRIEND_TAG: SkillTag = 'cognate.false-friend';

export function ruleFromTag(tag: SkillTag): CognateRuleId | undefined {
  if (!tag.startsWith('cognate.')) return undefined;
  const id = tag.slice('cognate.'.length) as CognateRuleId;
  return COGNATE_RULE_IDS.includes(id) ? id : undefined;
}

/**
 * Records one drill answer: the attempt itself, plus an ErrorEvent per skill tag
 * when it was not fully right.
 *
 * Both tables, one transaction. `drillLog` holds every attempt and is what
 * mastery and the estimator read; `errors` is the app-wide brain from SPEC §2,
 * so a weak sound law shows up on the Heute dashboard next to a weak dative.
 *
 * `ErrorEvent.cardId` takes the content id (`cog:t-s:water`, `ff:bekommen`).
 * These drills deliberately have no FSRS card — see ARCHITECTURE.md — so the field
 * carries the item identity instead, which is what every reader of it wants.
 */
export async function recordDrillAttempt(
  attempt: Omit<DrillAttempt, 'id'>,
  database: SprachwerkDB = db,
): Promise<void> {
  const events: ErrorEvent[] = attempt.correct
    ? []
    : attempt.skillTags.map((skillTag) => ({
        ts: attempt.ts,
        skillTag,
        cardId: attempt.itemId,
        userAnswer: attempt.answer,
        correct: attempt.expected,
        // Shape of the miss: a near-enough guess is a spelling-level slip, a
        // wide miss is a wrong word. The skill tag carries the real diagnosis.
        diffKind: attempt.score >= 0.55 ? 'spelling' : 'lexical',
      }));

  await database.transaction('rw', database.drillLog, database.errors, async () => {
    await database.drillLog.add(attempt);
    if (events.length > 0) await database.errors.bulkAdd(events);
  });
}

// ---------------------------------------------------------------------------
// Mastery
// ---------------------------------------------------------------------------

export interface RuleMastery {
  rule: CognateRuleId;
  attempts: number;
  correct: number;
  /** correct / attempts over the scored window, 0 when never attempted. */
  accuracy: number;
  /** Mean partial-credit score, which moves before accuracy does. */
  meanScore: number;
  mastered: boolean;
  /** How many more attempts before mastery can even be assessed. */
  attemptsToAssess: number;
}

/** Below this many attempts, accuracy is noise and mastery stays false. */
export const MASTERY_MIN_ATTEMPTS = 8;
/** Accuracy needed over the window to count a rule as mastered. */
export const MASTERY_ACCURACY = 0.8;
/** Only the most recent N attempts per rule count, so old failures fade. */
export const MASTERY_WINDOW = 20;

export function computeMastery(attempts: readonly DrillAttempt[]): RuleMastery[] {
  const byRule = new Map<CognateRuleId, DrillAttempt[]>();
  for (const rule of COGNATE_RULE_IDS) byRule.set(rule, []);

  for (const attempt of attempts) {
    for (const tag of attempt.skillTags) {
      const rule = ruleFromTag(tag);
      if (rule) byRule.get(rule)?.push(attempt);
    }
  }

  return COGNATE_RULE_IDS.map((rule) => {
    const all = (byRule.get(rule) ?? []).sort((a, b) => a.ts - b.ts);
    const window = all.slice(-MASTERY_WINDOW);
    const correct = window.filter((attempt) => attempt.correct).length;
    const accuracy = window.length > 0 ? correct / window.length : 0;
    const meanScore =
      window.length > 0
        ? window.reduce((sum, attempt) => sum + attempt.score, 0) / window.length
        : 0;
    return {
      rule,
      attempts: window.length,
      correct,
      accuracy,
      meanScore,
      mastered: window.length >= MASTERY_MIN_ATTEMPTS && accuracy >= MASTERY_ACCURACY,
      attemptsToAssess: Math.max(0, MASTERY_MIN_ATTEMPTS - window.length),
    };
  });
}

export async function ruleMastery(
  database: SprachwerkDB = db,
): Promise<RuleMastery[]> {
  const attempts = await database.drillLog.where('module').equals('cognate').toArray();
  return computeMastery(attempts);
}

/** Item ids the learner has already been shown, in any cognate drill. */
export async function seenItemIds(database: SprachwerkDB = db): Promise<Set<string>> {
  const attempts = await database.drillLog.where('module').equals('cognate').toArray();
  return new Set(attempts.map((attempt) => attempt.itemId));
}

// ---------------------------------------------------------------------------
// The Cognate Estimator
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Word Factory: per-rule mastery, tracked separately from per-word accuracy
// ---------------------------------------------------------------------------

export interface ItemStat {
  id: string;
  attempts: number;
  correct: number;
  accuracy: number;
}

export interface FactoryStats {
  /**
   * Accuracy per RULE — per gender rule, per prefix, or the compound-head rule.
   * This is the number the mastery grid shows, because SPEC §3.3c wants the
   * rule trained rather than the word.
   */
  byRule: ItemStat[];
  /**
   * Accuracy per WORD. Deliberately separate: a learner can be at 95% on the
   * -ung rule while still failing on two specific nouns, and conflating the two
   * hides both facts.
   */
  byItem: ItemStat[];
  attempts: number;
  correct: number;
}

function tally(rows: readonly { key: string; correct: boolean }[]): ItemStat[] {
  const map = new Map<string, { attempts: number; correct: number }>();
  for (const row of rows) {
    const current = map.get(row.key) ?? { attempts: 0, correct: 0 };
    current.attempts++;
    if (row.correct) current.correct++;
    map.set(row.key, current);
  }
  return [...map.entries()]
    .map(([id, value]) => ({
      id,
      attempts: value.attempts,
      correct: value.correct,
      accuracy: value.attempts > 0 ? value.correct / value.attempts : 0,
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts);
}

export function computeFactoryStats(attempts: readonly DrillAttempt[]): FactoryStats {
  const windowed = new Map<string, DrillAttempt[]>();
  for (const attempt of attempts) {
    if (!attempt.ruleId) continue;
    const list = windowed.get(attempt.ruleId) ?? [];
    list.push(attempt);
    windowed.set(attempt.ruleId, list);
  }
  // Same rolling window as the Cognate Bridge, so old failures fade.
  const ruleRows: { key: string; correct: boolean }[] = [];
  for (const [ruleId, list] of windowed) {
    for (const attempt of list.sort((a, b) => a.ts - b.ts).slice(-MASTERY_WINDOW)) {
      ruleRows.push({ key: ruleId, correct: attempt.correct });
    }
  }

  return {
    byRule: tally(ruleRows),
    byItem: tally(attempts.map((attempt) => ({ key: attempt.itemId, correct: attempt.correct }))),
    attempts: attempts.length,
    correct: attempts.filter((attempt) => attempt.correct).length,
  };
}

const FACTORY_MODULES: DrillAttempt['module'][] = ['gender', 'compound', 'prefix'];

export async function factoryStats(database: SprachwerkDB = db): Promise<FactoryStats> {
  const rows = await database.drillLog
    .where('module')
    .anyOf(FACTORY_MODULES)
    .toArray();
  return computeFactoryStats(rows);
}

/** Rule ids below the mastery bar, weakest first — drives drill selection. */
export function weakRuleIds(stats: FactoryStats, limit = 6): string[] {
  return stats.byRule
    .filter((row) => row.attempts >= 3 && row.accuracy < MASTERY_ACCURACY)
    .slice(0, limit)
    .map((row) => row.id);
}

export async function factorySeenItemIds(database: SprachwerkDB = db): Promise<Set<string>> {
  const rows = await database.drillLog.where('module').anyOf(FACTORY_MODULES).toArray();
  return new Set(rows.map((row) => row.itemId));
}

export interface EstimatorRuleRow {
  rule: CognateRuleId;
  mastered: boolean;
  /** B1/B2 pairs under this rule that have never appeared in a drill. */
  undrilledUpper: number;
  /** All pairs under this rule that have never appeared in a drill. */
  undrilledTotal: number;
}

export interface CognateEstimate {
  /** Rules meeting the mastery bar. */
  masteredRules: number;
  totalRules: number;
  /**
   * The headline: B1/B2 words in the corpus whose rule you have mastered and
   * which you have never been drilled on. Decodable without study, literally.
   */
  decodableUpper: number;
  /** Same, across all CEFR levels. */
  decodableTotal: number;
  /** B1/B2 pairs in the corpus, mastered or not. The honest denominator. */
  corpusUpper: number;
  corpusTotal: number;
  /** How many drill attempts the estimate rests on. */
  attempts: number;
  perRule: EstimatorRuleRow[];
}

export function computeEstimate(
  pairs: readonly CognatePair[],
  mastery: readonly RuleMastery[],
  seen: ReadonlySet<string>,
  attempts: number,
): CognateEstimate {
  const isUpper = (pair: CognatePair): boolean => pair.cefr === 'B1' || pair.cefr === 'B2';
  const masteredSet = new Set(mastery.filter((row) => row.mastered).map((row) => row.rule));

  const perRule: EstimatorRuleRow[] = COGNATE_RULE_IDS.map((rule) => {
    const ofRule = pairs.filter((pair) => pair.rule === rule && !seen.has(pair.id));
    return {
      rule,
      mastered: masteredSet.has(rule),
      undrilledUpper: ofRule.filter(isUpper).length,
      undrilledTotal: ofRule.length,
    };
  });

  const decodable = perRule.filter((row) => row.mastered);

  return {
    masteredRules: masteredSet.size,
    totalRules: COGNATE_RULE_IDS.length,
    decodableUpper: decodable.reduce((sum, row) => sum + row.undrilledUpper, 0),
    decodableTotal: decodable.reduce((sum, row) => sum + row.undrilledTotal, 0),
    corpusUpper: pairs.filter(isUpper).length,
    corpusTotal: pairs.length,
    attempts,
    perRule,
  };
}

export async function cognateEstimate(
  pairs: readonly CognatePair[],
  database: SprachwerkDB = db,
): Promise<CognateEstimate> {
  const attempts = await database.drillLog.where('module').equals('cognate').toArray();
  const mastery = computeMastery(attempts);
  const seen = new Set(attempts.map((attempt) => attempt.itemId));
  return computeEstimate(pairs, mastery, seen, attempts.length);
}
