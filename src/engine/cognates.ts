/**
 * The sound-law engine (SPEC §3.2).
 *
 * Two jobs:
 *  1. Align an English word with its German cognate and work out WHICH letters
 *     the rule moved, so the Rule Card can highlight the shift in place rather
 *     than just listing pairs. Seeing `wa[t]er → Wa[ss]er` is the whole lesson.
 *  2. Score a guess by edit distance with partial credit, because a learner who
 *     writes "Wasser" for the first time having only ever seen "water" has done
 *     the thing this module teaches, and one wrong vowel should not read as a
 *     failure.
 */
import type { MarkSpan } from '../types';
import { bareKey, levenshtein, looseKey, normalizeAnswer, strictKey } from './normalize';

// ---------------------------------------------------------------------------
// Marked words
// ---------------------------------------------------------------------------

/**
 * Content marks the shifting letters inline: `wa[t]er` / `Wa[ss]er`.
 *
 * This started out as a character-level diff between the two words, which is
 * hopeless: `eat` and `essen` share one letter, and no alignment heuristic is
 * going to conclude that `t` became `ss` rather than that the whole word
 * changed. Marking it in the source is unambiguous, reads correctly in the raw
 * JSON, and — the real win — turns "is this pair filed under the right rule?"
 * into an exact check the validator can run on all 400+ entries.
 */
export interface MarkedWord {
  /** The word with the brackets removed. This is what drills use. */
  plain: string;
  /** Offsets into `plain`, in order. */
  marks: MarkSpan[];
}

export class MarkSyntaxError extends Error {}

export function parseMarked(marked: string): MarkedWord {
  let plain = '';
  const marks: MarkSpan[] = [];
  let open: number | null = null;

  for (const char of marked) {
    if (char === '[') {
      if (open !== null) throw new MarkSyntaxError(`nested "[" in "${marked}"`);
      open = plain.length;
    } else if (char === ']') {
      if (open === null) throw new MarkSyntaxError(`unmatched "]" in "${marked}"`);
      if (open === plain.length) throw new MarkSyntaxError(`empty "[]" in "${marked}"`);
      marks.push({ start: open, end: plain.length });
      open = null;
    } else {
      plain += char;
    }
  }
  if (open !== null) throw new MarkSyntaxError(`unclosed "[" in "${marked}"`);
  return { plain, marks };
}

/** The marked substrings, e.g. ["t"] for `wa[t]er`. */
export function markedTexts(word: MarkedWord): string[] {
  return word.marks.map((mark) => word.plain.slice(mark.start, mark.end));
}

export type SegmentKind = 'same' | 'shift';

export interface Segment {
  kind: SegmentKind;
  text: string;
}

/** Splits a word into plain and highlighted runs for rendering. */
export function segments(plain: string, marks: readonly MarkSpan[]): Segment[] {
  const out: Segment[] = [];
  let cursor = 0;
  for (const mark of marks) {
    if (mark.start > cursor) out.push({ kind: 'same', text: plain.slice(cursor, mark.start) });
    out.push({ kind: 'shift', text: plain.slice(mark.start, mark.end) });
    cursor = mark.end;
  }
  if (cursor < plain.length) out.push({ kind: 'same', text: plain.slice(cursor) });
  return out;
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export type GuessVerdict = 'correct' | 'close' | 'warm' | 'miss';

export interface GuessScore {
  verdict: GuessVerdict;
  /** 0..1 similarity. 1.0 means it matched after umlaut and case folding. */
  score: number;
  /** Edit distance on the folded forms. */
  distance: number;
  /** True when only the initial capital differed — worth a note, not a penalty. */
  capitalisationOnly: boolean;
  /** True when only an umlaut was missing (schon for schön). */
  umlautOnly: boolean;
  expected: string;
  answer: string;
}

/** Above this, the guess counts as correct for the error log. */
export const CORRECT_THRESHOLD = 1;
export const CLOSE_THRESHOLD = 0.8;
export const WARM_THRESHOLD = 0.55;

/**
 * Scored on the folded key, so `Fuss` for `Fuß` and `Muenchen` for `München`
 * are full marks — the learner derived the word, which is the skill being
 * tested. Capitalisation is reported but never costs a point here: this is a
 * derivation drill, not a spelling drill.
 */
export function scoreGuess(expected: string, answer: string): GuessScore {
  const cleanExpected = normalizeAnswer(expected);
  const cleanAnswer = normalizeAnswer(answer);

  const exact = strictKey(cleanExpected) === strictKey(cleanAnswer);
  const caseInsensitive = looseKey(cleanExpected) === looseKey(cleanAnswer);
  const withoutUmlauts = bareKey(cleanExpected) === bareKey(cleanAnswer);

  const a = looseKey(cleanExpected);
  const b = looseKey(cleanAnswer);
  const distance = levenshtein(a, b);
  const longest = Math.max(a.length, b.length);
  const raw = longest === 0 ? 0 : 1 - distance / longest;

  const score = caseInsensitive ? 1 : Math.max(0, raw);
  const verdict: GuessVerdict =
    score >= CORRECT_THRESHOLD
      ? 'correct'
      : score >= CLOSE_THRESHOLD
        ? 'close'
        : score >= WARM_THRESHOLD
          ? 'warm'
          : 'miss';

  return {
    verdict,
    score,
    distance,
    capitalisationOnly: caseInsensitive && !exact,
    umlautOnly: !caseInsensitive && withoutUmlauts,
    expected: cleanExpected,
    answer: cleanAnswer,
  };
}

/**
 * The English side is graded more loosely: several English words are legitimate
 * glosses of one German word, so the content can supply alternatives and any of
 * them scores full marks. Articles are ignored.
 */
export function scoreEnglishGuess(accepted: readonly string[], answer: string): GuessScore {
  const stripArticle = (value: string): string =>
    normalizeAnswer(value)
      .toLowerCase()
      .replace(/^(to|a|an|the)\s+/, '')
      .trim();

  const cleanAnswer = stripArticle(answer);
  let best: GuessScore | null = null;

  for (const candidate of accepted) {
    const target = stripArticle(candidate);
    const distance = levenshtein(target, cleanAnswer);
    const longest = Math.max(target.length, cleanAnswer.length);
    const score = longest === 0 ? 0 : Math.max(0, 1 - distance / longest);
    if (!best || score > best.score) {
      best = {
        verdict:
          score >= CORRECT_THRESHOLD
            ? 'correct'
            : score >= CLOSE_THRESHOLD
              ? 'close'
              : score >= WARM_THRESHOLD
                ? 'warm'
                : 'miss',
        score,
        distance,
        capitalisationOnly: false,
        umlautOnly: false,
        expected: normalizeAnswer(accepted[0] ?? ''),
        answer: normalizeAnswer(answer),
      };
    }
  }

  return (
    best ?? {
      verdict: 'miss',
      score: 0,
      distance: cleanAnswer.length,
      capitalisationOnly: false,
      umlautOnly: false,
      expected: '',
      answer: normalizeAnswer(answer),
    }
  );
}
