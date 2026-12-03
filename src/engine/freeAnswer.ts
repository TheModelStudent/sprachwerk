/**
 * Fuzzy grading of free-written German (SPEC §3.5 requirement 7).
 *
 * A comprehension answer is not a cloze. "Weil das Ticket nur 49 Euro kostet"
 * and "Es kostet 49 Euro" are both right, and grading them by string distance
 * against one model answer would mark the second one wrong. So the measure here
 * is CONTENT-WORD RECALL: how much of the accepted answer's substance appears in
 * what was written, in any order, in any inflection.
 *
 * Function words are ignored on purpose. They are the part a learner gets wrong
 * for grammatical reasons, and this drill is testing comprehension, not grammar
 * — the grammar has its own cards. Being marked wrong on "der" here would teach
 * nothing and discourage plenty.
 */
import { bareKey, levenshtein, words } from './normalize';

/**
 * Closed-class words carrying no comprehension signal. Deliberately short: only
 * words whose presence or absence says nothing about whether the text was
 * understood.
 */
const STOPWORDS = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'eines',
  'und', 'oder', 'aber', 'denn', 'sondern', 'dass', 'weil', 'wenn', 'als', 'wie', 'ob',
  'ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr', 'man', 'sich',
  'ist', 'sind', 'war', 'waren', 'hat', 'haben', 'hatte', 'hatten', 'wird', 'werden', 'wurde',
  'in', 'im', 'an', 'am', 'auf', 'aus', 'bei', 'beim', 'mit', 'nach', 'von', 'vom', 'zu', 'zum',
  'zur', 'für', 'um', 'über', 'unter', 'vor', 'durch', 'gegen', 'ohne',
  'nicht', 'kein', 'keine', 'auch', 'noch', 'nur', 'schon', 'sehr', 'mehr', 'dann', 'so', 'da',
  'es', 'sein', 'seine', 'ihre', 'ihren', 'diese', 'dieser', 'dieses',
]);

export function contentWords(text: string): string[] {
  return words(text)
    .map((word) => bareKey(word))
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
}

/** Two content words match if they are equal after folding, or one is a prefix
 *  of the other (kostet/kosten/kostete), or they are within one edit. */
function wordMatches(expected: string, actual: string): boolean {
  if (expected === actual) return true;
  const shorter = expected.length <= actual.length ? expected : actual;
  const longer = expected.length <= actual.length ? actual : expected;
  // Prefix match handles inflection without a lemmatiser: German inflects at the
  // end. The stem floor is 3, not 4, because plenty of German nouns are three
  // letters (Zug, Hut, Bus) and a floor of 4 never matched them to their own
  // plural. The length cap is what keeps it from matching a compound instead —
  // Zug/Züge passes, Zug/Zugvogel does not.
  if (shorter.length >= 3 && longer.startsWith(shorter) && longer.length - shorter.length <= 3) {
    return true;
  }
  if (Math.abs(expected.length - actual.length) <= 2 && expected.length >= 4) {
    return levenshtein(expected, actual) <= 1;
  }
  return false;
}

export type AnswerVerdict = 'correct' | 'partial' | 'incorrect';

export interface AnswerScore {
  verdict: AnswerVerdict;
  /** 0..1 share of the best accepted answer's content words that were recalled. */
  recall: number;
  /** Which accepted answer scored best. */
  matched: string;
  /** Content words of the best answer that did not appear. */
  missing: string[];
  hit: string[];
}

export const CORRECT_AT = 0.7;
export const PARTIAL_AT = 0.35;

export function scoreFreeAnswer(
  accepted: readonly string[],
  answer: string,
): AnswerScore {
  const given = contentWords(answer);
  let best: AnswerScore = {
    verdict: 'incorrect',
    recall: 0,
    matched: accepted[0] ?? '',
    missing: [],
    hit: [],
  };

  for (const candidate of accepted) {
    const expected = contentWords(candidate);
    if (expected.length === 0) continue;

    const hit: string[] = [];
    const missing: string[] = [];
    for (const word of expected) {
      if (given.some((actual) => wordMatches(word, actual))) hit.push(word);
      else missing.push(word);
    }
    const recall = hit.length / expected.length;
    if (recall > best.recall) {
      best = {
        verdict: recall >= CORRECT_AT ? 'correct' : recall >= PARTIAL_AT ? 'partial' : 'incorrect',
        recall,
        matched: candidate,
        missing,
        hit,
      };
    }
  }

  // An empty answer is never partially right, whatever the stopword maths says.
  if (given.length === 0) {
    return { ...best, verdict: 'incorrect', recall: 0, hit: [] };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Summary comparison
// ---------------------------------------------------------------------------

export interface SummaryComparison {
  /** Content words of the model summary the learner also used. */
  shared: string[];
  /** Points in the model summary that the learner's version does not touch. */
  missed: string[];
  /** Things the learner wrote that are not in the model — not wrong, just extra. */
  extra: string[];
  coverage: number;
  learnerSentences: number;
  modelSentences: number;
}

const countSentences = (text: string): number =>
  text.split(/[.!?]+/).filter((part) => part.trim().length > 0).length;

/**
 * Deliberately NOT a score. A summary is not markable by string comparison, and
 * pretending otherwise would be the kind of fake number this app avoids. What
 * this returns is a reading aid: what both versions mention, and what the model
 * mentions that yours does not.
 */
export function compareSummaries(model: string, learner: string): SummaryComparison {
  const modelWords = [...new Set(contentWords(model))];
  const learnerWords = [...new Set(contentWords(learner))];

  const shared = modelWords.filter((word) =>
    learnerWords.some((actual) => wordMatches(word, actual)),
  );
  const missed = modelWords.filter((word) => !shared.includes(word));
  const extra = learnerWords.filter(
    (word) => !modelWords.some((expected) => wordMatches(expected, word)),
  );

  return {
    shared,
    missed,
    extra,
    coverage: modelWords.length > 0 ? shared.length / modelWords.length : 0,
    learnerSentences: countSentences(learner),
    modelSentences: countSentences(model),
  };
}
