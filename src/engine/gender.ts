/**
 * The Suffix→Gender Machine (SPEC §3.3c).
 *
 * German gender is roughly 80% predictable, and the point of this file is that
 * the prediction is *explained*: every verdict names the rule it came from, so
 * the drill can train the rule rather than the word.
 *
 * The override hierarchy, highest first:
 *
 *   1. Diminutive  — -chen / -lein are neuter and beat everything, including
 *                    the compound head. das Mädchen is the canonical case.
 *   2. Compound    — the gender of the LAST element. A compound never needs its
 *                    own gender learned; decompose it and you already know.
 *   3. Rules       — suffix, prefix and semantic rules by priority, then by
 *                    pattern length so -keit beats -heit-less -eit and -age
 *                    beats the generic -e.
 *   4. Exceptions  — checked before anything else, because a rule that quietly
 *                    gets die Mutter wrong teaches the learner to distrust it.
 */
import type { Gender, GenderRule } from '../types';

export type GenderVia =
  | 'exception'
  | 'diminutive'
  | 'compound-head'
  | 'rule'
  | 'known'
  | 'unknown';

export interface GenderVerdict {
  /** null only when nothing in the rule set applies. */
  gender: Gender | null;
  via: GenderVia;
  rule: GenderRule | null;
  /** 0..1. Mirrors the rule's stated reliability; 1 for a listed exception. */
  confidence: number;
  /** One line naming the mechanism, shown after every drill answer. */
  reason: string;
  /** When `via` is 'compound-head', the head that decided it. */
  head?: string;
  /** Rules that also matched but lost, most relevant first. Drives "why not X?". */
  alsoMatched: GenderRule[];
}

/** Strips a leading article if the caller passed "die Wohnung". */
export function bareNoun(input: string): string {
  return input
    .trim()
    .replace(/^(der|die|das)\s+/i, '')
    .trim();
}

function matches(rule: GenderRule, noun: string): boolean {
  const lower = noun.toLowerCase();
  // An anti-pattern kills the match outright: "Schein" ends in -in but is not
  // an agent noun, and "Raum" ends in -um but is not a Latin neuter.
  if (rule.blockedBy?.some((blocked) => lower.endsWith(blocked.toLowerCase()))) return false;
  switch (rule.kind) {
    case 'suffix':
      return lower.endsWith(rule.pattern.replace(/^-/, '').toLowerCase());
    case 'prefix':
      return lower.startsWith(rule.pattern.replace(/-$/, '').toLowerCase());
    case 'semantic':
      return (rule.members ?? []).some((member) => member.toLowerCase() === lower);
  }
}

/** Effective specificity: priority first, then how much of the word it pins down. */
function specificity(rule: GenderRule): number {
  const patternLength = rule.pattern.replace(/-/g, '').length;
  return rule.priority * 1000 + patternLength;
}

export interface PredictOptions {
  /**
   * Looks a noun up as a known compound and returns its head. Injected rather
   * than imported so `gender.ts` has no dependency on the compound corpus —
   * the rule engine must work on a noun nobody has ever decomposed.
   */
  compoundHead?: (noun: string) => string | undefined;
  /**
   * A gender the corpus already knows for this exact word — including one
   * learned from the compounds it heads (every -haus compound is neuter, so
   * Haus is neuter). Consulted only after every rule has failed, so it can
   * never override an explainable answer.
   */
  knownGender?: (noun: string) => Gender | undefined;
  /** Guards against a compound whose head is itself a compound, ad infinitum. */
  depth?: number;
}

export function predictGender(
  input: string,
  rules: readonly GenderRule[],
  options: PredictOptions = {},
): GenderVerdict {
  const noun = bareNoun(input);
  const depth = options.depth ?? 0;

  if (noun.length === 0) {
    return {
      gender: null,
      via: 'unknown',
      rule: null,
      confidence: 0,
      reason: 'Nothing to go on.',
      alsoMatched: [],
    };
  }

  // 1. A listed exception outranks its own rule. Getting die Mutter wrong would
  //    teach the learner that the -er rule cannot be trusted at all.
  for (const rule of rules) {
    const exception = rule.exceptions.find(
      (candidate) => bareNoun(candidate.word).toLowerCase() === noun.toLowerCase(),
    );
    if (exception) {
      return {
        gender: exception.gender,
        via: 'exception',
        rule,
        confidence: 1,
        reason: `Exception to ${rule.pattern}: ${exception.why}.`,
        alsoMatched: [],
      };
    }
  }

  const applicable = rules
    .filter((rule) => matches(rule, noun))
    .sort((a, b) => specificity(b) - specificity(a));

  // 2. Diminutives beat everything, including the compound head.
  const diminutive = applicable.find((rule) => rule.priority >= 100);
  if (diminutive) {
    return {
      gender: diminutive.gender,
      via: 'diminutive',
      rule: diminutive,
      confidence: diminutive.reliability / 100,
      reason: diminutive.statement,
      alsoMatched: applicable.filter((rule) => rule !== diminutive),
    };
  }

  // 3. Compound: the head carries the gender. Recurse, because the head may
  //    itself be explainable by a rule (Begrenzung → -ung → die).
  const head = depth < 4 ? options.compoundHead?.(noun) : undefined;
  if (head && head.toLowerCase() !== noun.toLowerCase()) {
    const inner = predictGender(head, rules, { ...options, depth: depth + 1 });
    if (inner.gender) {
      return {
        gender: inner.gender,
        via: 'compound-head',
        rule: inner.rule,
        confidence: inner.confidence,
        head,
        reason: `Compound: the head is ${head}, so the whole word takes its gender.${
          inner.rule ? ` ${inner.rule.statement}` : ''
        }`,
        alsoMatched: applicable,
      };
    }
    // The head is known but its gender is not derivable. Say so rather than
    // silently falling back to a rule about the wrong part of the word.
    return {
      gender: null,
      via: 'compound-head',
      rule: null,
      confidence: 0,
      head,
      reason: `Compound: the head is ${head}, so learn that one word and every compound ending in it comes free.`,
      alsoMatched: applicable,
    };
  }

  // 4. Ordinary rules.
  const winner = applicable[0];
  if (winner) {
    return {
      gender: winner.gender,
      via: 'rule',
      rule: winner,
      confidence: winner.reliability / 100,
      reason: winner.statement,
      alsoMatched: applicable.slice(1),
    };
  }

  // 5. No rule explains it, but the corpus may simply know it.
  const known = options.knownGender?.(noun);
  if (known) {
    return {
      gender: known,
      via: 'known',
      rule: null,
      confidence: 1,
      reason: `No suffix rule covers ${noun} — this one is learned, and then every compound ending in it comes free.`,
      alsoMatched: applicable,
    };
  }

  return {
    gender: null,
    via: 'unknown',
    rule: null,
    confidence: 0,
    reason: 'No rule covers this one — it has to be learned with its article.',
    alsoMatched: [],
  };
}

/** Every rule that matches, for the "why not X?" panel on a Rule Card. */
export function matchingRules(noun: string, rules: readonly GenderRule[]): GenderRule[] {
  const bare = bareNoun(noun);
  return rules.filter((rule) => matches(rule, bare)).sort((a, b) => specificity(b) - specificity(a));
}

export const ARTICLE: Record<Gender, string> = { m: 'der', f: 'die', n: 'das' };

export function withArticle(noun: string, gender: Gender): string {
  return `${ARTICLE[gender]} ${bareNoun(noun)}`;
}
