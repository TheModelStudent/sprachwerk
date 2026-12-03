/**
 * Drill selection for the Cognate Bridge.
 *
 * Two rules govern this, both from SPEC §3.2:
 *
 *  1. Guess-the-German must show "an English word the learner has never seen in
 *     German". A word you have already been shown tests recall, not derivation,
 *     and derivation is the entire point — so unseen items are always drawn
 *     first, and only when a rule runs out do previously-seen ones come back.
 *  2. Weak rules get more of the session. Slots are allocated across rules in
 *     proportion to how badly each is doing, with every rule guaranteed a look
 *     in so a rule you have never touched cannot be starved.
 */
import type { CognatePair, CognateRuleId, FalseFriend } from '../types';
import { COGNATE_RULE_IDS } from '../types';
import { mulberry32 } from './queue';
import type { RuleMastery } from './drillLog';

export type CognateDrillKind = 'guess-de' | 'guess-en' | 'false-friend';

export type DrillItem =
  | { kind: 'guess-de'; pair: CognatePair }
  | { kind: 'guess-en'; pair: CognatePair }
  | { kind: 'false-friend'; friend: FalseFriend };

export interface BuildDrillOptions {
  kind: CognateDrillKind;
  pairs: readonly CognatePair[];
  falseFriends: readonly FalseFriend[];
  mastery: readonly RuleMastery[];
  seen: ReadonlySet<string>;
  count: number;
  seed?: number;
  /** Restrict to one rule, for the drill button on a Rule Card. */
  onlyRule?: CognateRuleId;
}

/** How much of the session a rule deserves. Never zero: every rule gets a look. */
export function ruleNeed(mastery: RuleMastery): number {
  if (mastery.attempts === 0) return 1;
  if (mastery.mastered) return 0.25;
  return Math.max(0.4, 1 - mastery.accuracy);
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = out[i];
    const b = out[j];
    if (a === undefined || b === undefined) continue;
    out[i] = b;
    out[j] = a;
  }
  return out;
}

/** Unseen first (shuffled), then seen (shuffled). */
function preferUnseen<T extends { id: string }>(
  items: readonly T[],
  seen: ReadonlySet<string>,
  random: () => number,
): T[] {
  const unseen = shuffle(items.filter((item) => !seen.has(item.id)), random);
  const already = shuffle(items.filter((item) => seen.has(item.id)), random);
  return [...unseen, ...already];
}

export function buildCognateDrill(options: BuildDrillOptions): DrillItem[] {
  const { kind, pairs, falseFriends, mastery, seen, count } = options;
  const random = mulberry32(options.seed ?? Date.now());

  if (kind === 'false-friend') {
    return preferUnseen(falseFriends, seen, random)
      .slice(0, count)
      .map((friend) => ({ kind: 'false-friend' as const, friend }));
  }

  const rules = options.onlyRule ? [options.onlyRule] : [...COGNATE_RULE_IDS];
  const masteryById = new Map(mastery.map((row) => [row.rule, row]));
  const inScope = pairs.filter((pair) => rules.includes(pair.rule));

  // "Never seen" beats rule weighting, and the order matters. Spreading the
  // session across rules is an optimisation; showing an English word the
  // learner has never met in German is the requirement (SPEC §3.2) — a word
  // already seen tests recall instead of derivation. So when there are enough
  // unseen words to fill the session, the seen ones are off the table entirely,
  // and the rule weighting below distributes what is left.
  const unseen = inScope.filter((pair) => !seen.has(pair.id));
  const eligible = unseen.length >= count ? unseen : inScope;

  const pools = new Map<CognateRuleId, CognatePair[]>();
  for (const rule of rules) {
    const ofRule = eligible.filter((pair) => pair.rule === rule);
    if (ofRule.length > 0) pools.set(rule, preferUnseen(ofRule, seen, random));
  }
  if (pools.size === 0) return [];

  // Largest-remainder allocation, so the slot counts sum to exactly `count`.
  const needs = [...pools.keys()].map((rule) => ({
    rule,
    need: masteryById.get(rule) ? ruleNeed(masteryById.get(rule)!) : 1,
  }));
  const totalNeed = needs.reduce((sum, entry) => sum + entry.need, 0);
  const exact = needs.map((entry) => ({ ...entry, slots: (entry.need / totalNeed) * count }));
  const allocation = new Map<CognateRuleId, number>(
    exact.map((entry) => [entry.rule, Math.floor(entry.slots)]),
  );
  let assigned = [...allocation.values()].reduce((sum, value) => sum + value, 0);
  const byRemainder = [...exact].sort(
    (a, b) => (b.slots - Math.floor(b.slots)) - (a.slots - Math.floor(a.slots)),
  );
  for (let i = 0; assigned < count && byRemainder.length > 0; i++) {
    const entry = byRemainder[i % byRemainder.length]!;
    allocation.set(entry.rule, (allocation.get(entry.rule) ?? 0) + 1);
    assigned++;
  }

  const picked: CognatePair[] = [];
  for (const [rule, slots] of allocation) {
    picked.push(...(pools.get(rule) ?? []).slice(0, slots));
  }

  // Top up from whatever is left if some rules had too few pairs to fill their
  // allocation, so a short session is never silently shorter than requested.
  if (picked.length < count) {
    const used = new Set(picked.map((pair) => pair.id));
    const leftovers = shuffle(
      [...pools.values()].flat().filter((pair) => !used.has(pair.id)),
      random,
    );
    picked.push(...leftovers.slice(0, count - picked.length));
  }

  return shuffle(picked, random)
    .slice(0, count)
    .map((pair) => ({ kind, pair }) as DrillItem);
}

/** Answers accepted for the English side of a reverse drill. */
export function acceptedEnglish(pair: CognatePair): string[] {
  return splitAlternatives(pair.english);
}

/** Answers accepted for a false-friend prompt. */
export function acceptedMeanings(friend: FalseFriend): string[] {
  return splitAlternatives(friend.actualMeaning);
}

function splitAlternatives(value: string): string[] {
  return value
    .split(/[,;]|\bor\b/)
    .map((part) => part.replace(/\([^)]*\)/g, '').trim())
    .filter((part) => part.length > 0);
}
