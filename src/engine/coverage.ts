/**
 * The i+1 selector (SPEC §3.5).
 *
 * Coverage is the share of a text's running tokens whose lemma the learner
 * already knows. It is computed over TOKENS, not types, because what makes a
 * text readable is how often you stop, and you stop once per unknown token, not
 * once per unknown word type.
 *
 * The band that matters is 95-98%. Below it there are too many gaps to follow
 * the thread; above it there is nothing new to acquire.
 */
import type { KnownState, ReaderText } from '../types';
import { lemmatize, type LemmatiseOptions } from './lemma';
import { tokenize, type Token } from './text';

export const IDEAL_MIN = 0.95;
export const IDEAL_MAX = 0.98;

export interface TokenAnalysis extends Token {
  lemma: string;
  /** How the lemmatiser got there. */
  via: string;
  /** True when the lemma is in a dictionary the app can gloss from. */
  inDictionary: boolean;
  state: KnownState;
}

export interface Coverage {
  tokens: number;
  known: number;
  learning: number;
  unknown: number;
  /** known / tokens, 0..1. */
  ratio: number;
  /** Distinct unknown lemmas, most frequent first. */
  unknownLemmas: { lemma: string; count: number }[];
  /** How far outside the 95-98% band, 0 when inside it. */
  distanceFromIdeal: number;
}

export interface AnalyseOptions extends LemmatiseOptions {
  /** The learner's per-lemma state. Anything absent counts as unknown. */
  stateOf: (lemma: string) => KnownState;
}

export function analyseTokens(text: string, options: AnalyseOptions): TokenAnalysis[] {
  return tokenize(text).map((token) => {
    const result = lemmatize(token.text, options);
    return {
      ...token,
      lemma: result.lemma,
      via: result.via,
      inDictionary: result.known,
      state: options.stateOf(result.lemma),
    };
  });
}

export function coverageOf(analysis: readonly TokenAnalysis[]): Coverage {
  const counts = { known: 0, learning: 0, unknown: 0 };
  const unknownLemmas = new Map<string, number>();

  for (const token of analysis) {
    counts[token.state]++;
    if (token.state === 'unknown') {
      unknownLemmas.set(token.lemma, (unknownLemmas.get(token.lemma) ?? 0) + 1);
    }
  }

  const tokens = analysis.length;
  // A 'learning' word is one you have met but not settled; it does not stop you
  // reading, so it counts as known for coverage and is reported separately.
  const known = counts.known + counts.learning;
  const ratio = tokens > 0 ? known / tokens : 0;

  return {
    tokens,
    known: counts.known,
    learning: counts.learning,
    unknown: counts.unknown,
    ratio,
    unknownLemmas: [...unknownLemmas.entries()]
      .map(([lemma, count]) => ({ lemma, count }))
      .sort((a, b) => b.count - a.count),
    distanceFromIdeal:
      ratio < IDEAL_MIN ? IDEAL_MIN - ratio : ratio > IDEAL_MAX ? ratio - IDEAL_MAX : 0,
  };
}

export function analyseText(text: string, options: AnalyseOptions): Coverage {
  return coverageOf(analyseTokens(text, options));
}

export function fullText(text: ReaderText): string {
  return text.paragraphs.join('\n\n');
}

export type CoverageVerdict = 'too-hard' | 'just-right' | 'too-easy';

export function verdictOf(coverage: Coverage): CoverageVerdict {
  if (coverage.ratio < IDEAL_MIN) return 'too-hard';
  if (coverage.ratio > IDEAL_MAX) return 'too-easy';
  return 'just-right';
}

export interface RankedText {
  text: ReaderText;
  coverage: Coverage;
  verdict: CoverageVerdict;
}

/**
 * Sorts by "just right" first, then by how close to the band. Within the band,
 * the harder text comes first — that is the one with the most to learn.
 */
export function rankTexts(
  texts: readonly ReaderText[],
  options: AnalyseOptions,
): RankedText[] {
  return texts
    .map((text) => {
      const coverage = analyseText(fullText(text), options);
      return { text, coverage, verdict: verdictOf(coverage) };
    })
    .sort((a, b) => {
      if (a.coverage.distanceFromIdeal !== b.coverage.distanceFromIdeal) {
        return a.coverage.distanceFromIdeal - b.coverage.distanceFromIdeal;
      }
      return a.coverage.ratio - b.coverage.ratio;
    });
}
