/**
 * Compiles cognates.json and checks the things a human editor will get wrong.
 *
 * The load-bearing check is the alignment one: every pair is run through
 * `alignCognate`, and a pair whose rule is not visible in the letters is an
 * error, not a warning. A mis-filed pair does not just look odd on the Rule
 * Card — it teaches the wrong correspondence, which is worse than teaching
 * nothing.
 */
import type { CognatePair, CognateRule, CognateRuleId, FalseFriend } from '../types';
import { COGNATE_RULE_IDS } from '../types';
import { markedTexts, MarkSyntaxError, parseMarked, type MarkedWord } from '../engine/cognates';
import { cognateFileSchema, type CognateFile } from './schema';
import type { ContentIssue, IssueSeverity } from './compile';

export interface CognateCompileResult {
  rules: CognateRule[];
  pairs: CognatePair[];
  falseFriends: FalseFriend[];
  issues: ContentIssue[];
  /** Pair counts per rule, for the validator's report. */
  countsByRule: Record<string, number>;
  /** Rules declared in code but with no pairs authored. */
  emptyRules: CognateRuleId[];
}

/**
 * Minimum pairs per rule before the validator complains a rule is thin.
 * Deliberately not higher: y→g and k→ch are genuinely small classes in the
 * language, and padding them with dubious etymologies would teach noise.
 */
export const MIN_PAIRS_PER_RULE = 12;

export function slug(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function pairId(rule: CognateRuleId, english: string): string {
  return `cog:${rule}:${slug(english)}`;
}

export function falseFriendId(german: string): string {
  return `ff:${slug(german)}`;
}

/** German capitalises nouns and only nouns, so this is a reliable test. */
function looksLikeNoun(word: string): boolean {
  const first = word.trim().charAt(0);
  return first !== '' && first === first.toUpperCase() && first !== first.toLowerCase();
}

/**
 * Does the example sentence actually contain the word it is illustrating?
 * Verbs inflect, so a stem match is enough; nouns must appear more or less
 * whole.
 */
function exampleUsesWord(example: string, word: string): boolean {
  const haystack = example.toLowerCase();
  const needle = word.toLowerCase();
  if (haystack.includes(needle)) return true;
  const stemLength = Math.max(4, needle.length - 3);
  return needle.length > 4 && haystack.includes(needle.slice(0, stemLength));
}

export function compileCognateFile(raw: unknown): CognateCompileResult {
  const parsed = cognateFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      rules: [],
      pairs: [],
      falseFriends: [],
      issues: parsed.error.issues.map((issue) => ({
        severity: 'error' as const,
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
      countsByRule: {},
      emptyRules: [...COGNATE_RULE_IDS],
    };
  }
  return compileCognates(parsed.data);
}

export function compileCognates(file: CognateFile): CognateCompileResult {
  const issues: ContentIssue[] = [];
  const push = (severity: IssueSeverity, path: string, message: string, id?: string): void => {
    issues.push({ severity, path, message, ...(id ? { sentenceId: id } : {}) });
  };

  // --- rules ---------------------------------------------------------------
  const rules: CognateRule[] = [];
  const ruleById = new Map<CognateRuleId, CognateRule>();
  file.rules.forEach((rule, index) => {
    if (ruleById.has(rule.id)) {
      push('error', `rules[${index}].id`, `duplicate rule "${rule.id}"`);
      return;
    }
    const compiled = rule as CognateRule;
    ruleById.set(rule.id, compiled);
    rules.push(compiled);
  });

  for (const id of COGNATE_RULE_IDS) {
    if (!ruleById.has(id)) push('error', 'rules', `no rule authored for "${id}"`);
  }

  // --- pairs ---------------------------------------------------------------
  const pairs: CognatePair[] = [];
  const seenPairIds = new Set<string>();
  const countsByRule: Record<string, number> = {};

  file.pairs.forEach((pair, index) => {
    const path = `pairs[${index}]`;

    // Parse the marks BEFORE building the id: the id is derived from the plain
    // word, so moving a bracket to correct the highlighting does not orphan the
    // learner's drill history for that word.
    let english: MarkedWord;
    let german: MarkedWord;
    try {
      english = parseMarked(pair.english);
      german = parseMarked(pair.german);
    } catch (error) {
      push(
        'error',
        `${path}`,
        error instanceof MarkSyntaxError ? error.message : String(error),
        pairId(pair.rule, pair.english),
      );
      return;
    }

    const id = pairId(pair.rule, english.plain);

    if (seenPairIds.has(id)) {
      push('error', `${path}.english`, `duplicate pair "${english.plain}" under rule ${pair.rule}`, id);
      return;
    }
    const rule = ruleById.get(pair.rule);
    if (!rule) {
      push('error', `${path}.rule`, `unknown rule "${pair.rule}"`, id);
      return;
    }

    const noun = looksLikeNoun(german.plain);
    if (noun && !pair.gender) {
      push('error', `${path}.gender`, `"${german.plain}" is capitalised, so it is a noun and needs a gender`, id);
    }
    if (!noun && pair.gender) {
      push('error', `${path}.gender`, `"${german.plain}" is not a noun but has a gender`, id);
    }
    if (rule.gender && pair.gender && pair.gender !== rule.gender) {
      push(
        'error',
        `${path}.gender`,
        `rule ${rule.id} always makes ${rule.gender} nouns, but this is ${pair.gender}`,
        id,
      );
    }

    // --- the check that keeps the corpus honest ---------------------------
    // Every marked pair must actually be an instance of the rule it is filed
    // under. A mis-filed pair does not merely look odd on the Rule Card, it
    // teaches a correspondence that does not exist.
    const enMarks = markedTexts(english);
    const deMarks = markedTexts(german);

    if (enMarks.length === 0 || deMarks.length === 0) {
      push('error', `${path}`, 'mark the shifting letters with [ ] on both sides, e.g. wa[t]er / Wa[ss]er', id);
    } else if (enMarks.length !== deMarks.length) {
      push(
        'error',
        `${path}`,
        `${enMarks.length} marked group(s) in English but ${deMarks.length} in German — they pair up in order`,
        id,
      );
    } else {
      const expectedRules: CognateRuleId[] = [pair.rule, ...(pair.alsoRules ?? [])];
      if (expectedRules.length !== enMarks.length) {
        push(
          'error',
          `${path}.alsoRules`,
          `${enMarks.length} marked group(s) but ${expectedRules.length} rule(s) named — list every extra rule in alsoRules, in mark order`,
          id,
        );
      }
      enMarks.forEach((enText, markIndex) => {
        const deText = deMarks[markIndex] ?? '';
        const ruleId = expectedRules[markIndex];
        const against = ruleId ? ruleById.get(ruleId) : undefined;
        if (!against) {
          if (ruleId) push('error', `${path}.alsoRules`, `unknown rule "${ruleId}"`, id);
          return;
        }
        const from = enText.toLowerCase();
        const to = deText.toLowerCase();
        if (!against.fromForms.includes(from)) {
          push(
            'error',
            `${path}.english`,
            `marked "${enText}" is not a form of rule ${against.id} (expected one of ${against.fromForms.join(', ')})`,
            id,
          );
        }
        if (!against.toForms.includes(to)) {
          push(
            'error',
            `${path}.german`,
            `marked "${deText}" is not a form of rule ${against.id} (expected one of ${against.toForms.join(', ')})`,
            id,
          );
        }
      });
    }

    // Suffix rules must mark the END of the word, or they are not suffix rules.
    if (rule.kind === 'suffix') {
      const lastEn = english.marks[english.marks.length - 1];
      const lastDe = german.marks[german.marks.length - 1];
      if (lastEn && lastEn.end !== english.plain.length) {
        push('error', `${path}.english`, `rule ${rule.id} is a suffix rule, so the mark must end the word`, id);
      }
      if (lastDe && lastDe.end !== german.plain.length) {
        push('error', `${path}.german`, `rule ${rule.id} is a suffix rule, so the mark must end the word`, id);
      }
    }

    if (!exampleUsesWord(pair.example, german.plain)) {
      push('warning', `${path}.example`, `example does not contain "${german.plain}"`, id);
    }
    if (!/[.!?]$/.test(pair.example.trim())) {
      push('warning', `${path}.example`, 'example should be a full sentence ending in punctuation', id);
    }

    seenPairIds.add(id);
    countsByRule[pair.rule] = (countsByRule[pair.rule] ?? 0) + 1;
    pairs.push({
      id,
      english: english.plain,
      german: german.plain,
      englishMarks: english.marks,
      germanMarks: german.marks,
      rule: pair.rule,
      confidence: pair.confidence,
      cefr: pair.cefr,
      example: pair.example,
      ...(pair.gender ? { gender: pair.gender } : {}),
      ...(pair.alsoRules ? { alsoRules: pair.alsoRules } : {}),
      ...(pair.note ? { note: pair.note } : {}),
    });
  });

  for (const id of COGNATE_RULE_IDS) {
    const count = countsByRule[id] ?? 0;
    if (count > 0 && count < MIN_PAIRS_PER_RULE) {
      push('warning', 'pairs', `rule "${id}" has only ${count} pairs (want ${MIN_PAIRS_PER_RULE}+)`);
    }
  }

  // A suffix rule that forms nouns must declare their gender — that IS the
  // lesson for -tion, -ität, -ismus and -ie. Checked after the pairs, because
  // whether a rule forms nouns is a fact about its pairs, not its declaration.
  for (const rule of rules) {
    if (rule.kind !== 'suffix' || rule.gender) continue;
    if (pairs.some((pair) => pair.rule === rule.id && pair.gender)) {
      push(
        'warning',
        `rules.${rule.id}.gender`,
        'this suffix forms nouns but the rule does not say which gender they take',
      );
    }
  }

  // --- false friends -------------------------------------------------------
  const falseFriends: FalseFriend[] = [];
  const seenFriendIds = new Set<string>();

  file.falseFriends.forEach((friend, index) => {
    const path = `falseFriends[${index}]`;
    const id = falseFriendId(friend.german);

    if (seenFriendIds.has(id)) {
      push('error', `${path}.german`, `duplicate false friend "${friend.german}"`, id);
      return;
    }
    const noun = looksLikeNoun(friend.german);
    if (noun && !friend.gender) {
      push('error', `${path}.gender`, `"${friend.german}" is a noun and needs a gender`, id);
    }
    if (!noun && friend.gender) {
      push('error', `${path}.gender`, `"${friend.german}" is not a noun but has a gender`, id);
    }
    if (!exampleUsesWord(friend.example, friend.german)) {
      push('warning', `${path}.example`, `example does not contain "${friend.german}"`, id);
    }
    if (friend.actualMeaning.toLowerCase().trim() === friend.looksLike.toLowerCase().trim()) {
      push('error', `${path}.actualMeaning`, 'actualMeaning equals looksLike, so this is not a false friend', id);
    }

    seenFriendIds.add(id);
    falseFriends.push({ id, ...friend });
  });

  const emptyRules = COGNATE_RULE_IDS.filter((id) => (countsByRule[id] ?? 0) === 0);
  for (const id of emptyRules) {
    push('error', 'pairs', `rule "${id}" has no pairs at all`);
  }

  return { rules, pairs, falseFriends, issues, countsByRule, emptyRules };
}
