/**
 * The gloss card (SPEC §3.5).
 *
 * This file is where the first two phases pay off. Clicking a word assembles an
 * answer from four engines that already exist:
 *
 *   gender.ts     → the article, and the RULE that predicts it
 *   morphology.ts → the compound split, head last, and the prefix verb's operator
 *   cognates.ts   → the English relative and the sound law that produced it
 *   lemma.ts      → which dictionary form we are actually looking at
 *
 * A word with no dictionary entry still produces a useful card, because gender,
 * decomposition and cognate are all derivable from rules. Only the meaning
 * genuinely requires a lexicon, and the card says so plainly rather than
 * inventing one.
 */
import type {
  CognatePair,
  Compound,
  Gender,
  GenderRule,
  GlossaryEntry,
  Lexeme,
  PrefixEntry,
  PrefixVerb,
} from '../types';
import { predictGender, type GenderVerdict, type PredictOptions } from './gender';
import { headLabel } from './morphology';
import { lemmatize, type LemmatiseOptions } from './lemma';

export interface GlossSources {
  lexeme?: (lemma: string) => Lexeme | undefined;
  glossary?: (lemma: string) => GlossaryEntry | undefined;
  compound?: (word: string) => Compound | undefined;
  /** Finds the prefix verb whose infinitive matches, for the valency line. */
  prefixVerb?: (lemma: string) => { verb: PrefixVerb; prefix: PrefixEntry } | undefined;
  cognate?: (german: string) => CognatePair | undefined;
  genderRules: readonly GenderRule[];
  predictOptions: PredictOptions;
  lemmatise: LemmatiseOptions;
}

export interface GlossCard {
  /** The word as it appeared in the text. */
  surface: string;
  lemma: string;
  /** How the lemmatiser reduced it, so a wrong reduction is visible not hidden. */
  via: string;
  /** English meaning, or undefined when nothing in the app knows it. */
  meaning?: string;
  pos?: string;
  gender?: Gender;
  /** Where the gender came from — a rule, the compound head, or a dictionary. */
  genderVerdict?: GenderVerdict;
  plural?: string;
  compound?: Compound;
  /** Compound head, already labelled ("-keit" keeps its hyphen). */
  head?: string;
  prefixVerb?: { verb: PrefixVerb; prefix: PrefixEntry };
  cognate?: CognatePair;
  /** Valency: the case or preposition this verb demands. */
  valency?: string;
  cefr?: string;
  /** True when neither the lexicon nor the text's glossary had a meaning. */
  unglossed: boolean;
}

function valencyOf(lexeme: Lexeme | undefined): string | undefined {
  const verb = lexeme?.verb;
  if (!verb) return undefined;
  const parts: string[] = [];
  if (verb.valency.case) parts.push(`takes the ${verb.valency.case}`);
  for (const prep of verb.valency.preposition ?? []) {
    parts.push(`${prep.prep} + ${prep.case}${prep.sense ? ` (${prep.sense})` : ''}`);
  }
  if (verb.valency.reflexive) parts.push(`reflexive, ${verb.valency.reflexive}`);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function buildGloss(surface: string, sources: GlossSources): GlossCard {
  const reduced = lemmatize(surface, sources.lemmatise);
  const lemma = reduced.lemma;

  const lexeme = sources.lexeme?.(lemma);
  const glossary = sources.glossary?.(lemma);
  const compound = sources.compound?.(lemma) ?? sources.compound?.(surface);
  const prefixVerb = sources.prefixVerb?.(lemma);
  const cognate = sources.cognate?.(lemma);

  // Gender: the dictionary wins when it has one, because it is a fact rather
  // than a prediction. Otherwise the rule engine explains its guess.
  const stated = lexeme?.gender ?? glossary?.gender ?? compound?.gender;
  const verdict = predictGender(lemma, sources.genderRules, sources.predictOptions);
  const gender = stated ?? verdict.gender ?? undefined;

  const meaning = lexeme?.gloss?.join(', ') ?? glossary?.gloss ?? compound?.meaning;

  return {
    surface,
    lemma,
    via: reduced.via,
    unglossed: meaning === undefined,
    ...(meaning ? { meaning } : {}),
    ...(lexeme?.pos ?? glossary?.pos ? { pos: lexeme?.pos ?? glossary?.pos } : {}),
    ...(gender ? { gender } : {}),
    // The verdict rides along whenever it can explain something — a rule that
    // fired, or a head that decided it. Showing the dictionary's gender without
    // the mechanism behind it is exactly the item-memorisation this app avoids,
    // so the explanation is attached even when the gender itself came from the
    // dictionary.
    ...(gender && verdict.via !== 'unknown' ? { genderVerdict: verdict } : {}),
    ...(lexeme?.plural ? { plural: lexeme.plural } : {}),
    ...(compound ? { compound, head: headLabel(compound) } : {}),
    ...(prefixVerb ? { prefixVerb } : {}),
    ...(cognate ? { cognate } : {}),
    ...(valencyOf(lexeme) ? { valency: valencyOf(lexeme)! } : {}),
    ...(lexeme?.cefr ?? compound?.cefr ? { cefr: lexeme?.cefr ?? compound?.cefr } : {}),
  };
}
