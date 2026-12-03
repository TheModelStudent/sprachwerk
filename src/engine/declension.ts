/**
 * Adjective endings as ONE RULE, not a 48-cell table (SPEC §3.4b).
 *
 * The principle: **a noun phrase must show its gender and case exactly once.**
 * Everything else follows.
 *
 *   - If the determiner already shows it, the adjective is lazy and takes a
 *     WEAK ending: -e in the five easy slots, -en everywhere else.
 *   - If there is no determiner, the adjective has to do the determiner's job,
 *     so it takes the STRONG ending — which is just the der/die/das ending.
 *   - `ein/kein/mein` fail to show it in exactly three slots (nom-m, nom-n,
 *     acc-n), so the adjective steps in there and nowhere else.
 *
 * The two ending tables below are therefore not the thing being taught; they are
 * what the rule *produces*. `explainDeclension` returns the reasoning, and the
 * UI shows that rather than the grid.
 */
import type { Gender } from '../types';

export type Case = 'nom' | 'acc' | 'dat' | 'gen';
export type NounNumber = 'sg' | 'pl';

/** Plural is a fourth column alongside the three genders, as German treats it. */
export type Slot = Gender | 'pl';

export const CASES: readonly Case[] = ['nom', 'acc', 'dat', 'gen'];
export const SLOTS: readonly Slot[] = ['m', 'f', 'n', 'pl'];

export type DeterminerKind = 'none' | 'der' | 'ein';

/** Which real words behave as which kind. */
export const DER_WORDS = [
  'der', 'dieser', 'jener', 'jeder', 'welcher', 'mancher', 'solcher', 'alle', 'beide',
] as const;

export const EIN_WORDS = [
  'ein', 'kein', 'mein', 'dein', 'sein', 'ihr', 'unser', 'euer', 'Ihr',
] as const;

export function determinerKind(word: string | null | undefined): DeterminerKind {
  if (!word) return 'none';
  const lower = word.toLowerCase();
  if ((DER_WORDS as readonly string[]).includes(lower)) return 'der';
  if ((EIN_WORDS as readonly string[]).includes(lower)) return 'ein';
  return 'none';
}

// ---------------------------------------------------------------------------
// The der/die/das endings — the shape every strong ending copies
// ---------------------------------------------------------------------------

const DER_ENDING: Record<Case, Record<Slot, string>> = {
  nom: { m: 'er', f: 'e', n: 'es', pl: 'e' },
  acc: { m: 'en', f: 'e', n: 'es', pl: 'e' },
  dat: { m: 'em', f: 'er', n: 'em', pl: 'en' },
  gen: { m: 'es', f: 'er', n: 'es', pl: 'er' },
};

/**
 * Strong = the adjective carries the signal, so it copies der/die/das.
 *
 * The single exception is masculine and neuter genitive: the NOUN already shows
 * the case with its own -(e)s (`guten Weines`), so the adjective steps back to
 * -en. This is the one place the "exactly once" rule is satisfied by the noun
 * rather than by the determiner or the adjective, and it is worth knowing rather
 * than being surprised by.
 */
const STRONG: Record<Case, Record<Slot, string>> = {
  nom: { ...DER_ENDING.nom },
  acc: { ...DER_ENDING.acc },
  dat: { ...DER_ENDING.dat },
  gen: { m: 'en', f: 'er', n: 'en', pl: 'er' },
};

/**
 * Weak = the determiner already carried the signal, so the adjective goes flat.
 * `-e` in exactly five slots; `-en` in the other eleven.
 */
const WEAK: Record<Case, Record<Slot, string>> = {
  nom: { m: 'e', f: 'e', n: 'e', pl: 'en' },
  acc: { m: 'en', f: 'e', n: 'e', pl: 'en' },
  dat: { m: 'en', f: 'en', n: 'en', pl: 'en' },
  gen: { m: 'en', f: 'en', n: 'en', pl: 'en' },
};

/** The three cells where ein-words show no ending, and so signal nothing. */
const EIN_BLIND_SPOTS: readonly `${Case}:${Slot}`[] = ['nom:m', 'nom:n', 'acc:n'];

export function isEinBlindSpot(kase: Case, slot: Slot): boolean {
  return (EIN_BLIND_SPOTS as readonly string[]).includes(`${kase}:${slot}`);
}

/**
 * Does the determiner itself show gender and case in this cell?
 *
 * This single predicate is the whole module. Everything else reads off it.
 */
export function determinerSignals(kind: DeterminerKind, kase: Case, slot: Slot): boolean {
  if (kind === 'none') return false;
  if (kind === 'der') return true;
  // An ein-word is bare in exactly three cells; plural ein-words (keine, meine)
  // do carry an ending, so they signal normally.
  return !isEinBlindSpot(kase, slot);
}

export type SignalSlot = 'article' | 'adjective' | 'noun';
export type Strength = 'strong' | 'weak';

export interface DeclensionResult {
  ending: string;
  strength: Strength;
  /** Which of the three slots is carrying gender/case. Exactly one, always. */
  signal: SignalSlot;
  /** One line naming the mechanism, shown instead of a table. */
  why: string;
}

export function declineAdjective(
  kind: DeterminerKind,
  kase: Case,
  slot: Slot,
): DeclensionResult {
  const signalled = determinerSignals(kind, kase, slot);

  if (signalled) {
    return {
      ending: WEAK[kase][slot],
      strength: 'weak',
      signal: 'article',
      why:
        kind === 'der'
          ? 'the article already shows gender and case, so the adjective goes flat'
          : 'this ein-word has an ending here, so it shows gender and case and the adjective goes flat',
    };
  }

  // Masculine and neuter genitive: the noun's own -(e)s is the signal.
  if (kase === 'gen' && (slot === 'm' || slot === 'n')) {
    return {
      ending: STRONG.gen[slot],
      strength: 'strong',
      signal: 'noun',
      why: 'the noun itself takes -(e)s here, so that is where the case shows — the adjective stays -en',
    };
  }

  return {
    ending: STRONG[kase][slot],
    strength: 'strong',
    signal: 'adjective',
    why:
      kind === 'none'
        ? 'there is no article, so the adjective has to do the article’s job and takes the der/die/das ending'
        : 'ein has no ending here, so it shows nothing — the adjective steps in and takes the der/die/das ending',
  };
}

// ---------------------------------------------------------------------------
// Building whole noun phrases, so drills can be infinite
// ---------------------------------------------------------------------------

/** The determiner's own form, needed to render the phrase. */
export function determinerForm(base: string, kase: Case, slot: Slot): string {
  const kind = determinerKind(base);
  if (kind === 'none') return '';

  if (kind === 'der') {
    // Definite article is irregular; the rest are regular der-words.
    if (base.toLowerCase() === 'der') {
      const DEFINITE: Record<Case, Record<Slot, string>> = {
        nom: { m: 'der', f: 'die', n: 'das', pl: 'die' },
        acc: { m: 'den', f: 'die', n: 'das', pl: 'die' },
        dat: { m: 'dem', f: 'der', n: 'dem', pl: 'den' },
        gen: { m: 'des', f: 'der', n: 'des', pl: 'der' },
      };
      return DEFINITE[kase][slot];
    }
    const stem = base.replace(/er$|e$/, '');
    return stem + DER_ENDING[kase][slot];
  }

  // ein-words: bare in the three blind spots, otherwise der-word endings.
  const stem = base;
  if (isEinBlindSpot(kase, slot)) return stem;
  return stem + DER_ENDING[kase][slot];
}

export interface NounPhraseSpec {
  /** Determiner base form, or null for none. */
  determiner: string | null;
  adjective: string;
  noun: string;
  gender: Gender;
  number: NounNumber;
  case: Case;
  /** Plural form of the noun, required when `number` is 'pl'. */
  plural?: string;
}

export interface NounPhrase {
  text: string;
  parts: { determiner: string; adjective: string; noun: string };
  declension: DeclensionResult;
  slot: Slot;
}

/**
 * Nouns take endings too, and forgetting them is the commonest way a technically
 * correct adjective ending still lands in a wrong phrase.
 */
export function declineNoun(
  noun: string,
  gender: Gender,
  number: NounNumber,
  kase: Case,
  plural?: string,
): string {
  if (number === 'pl') {
    const base = plural ?? noun;
    // Dative plural adds -n unless the plural already ends in -n or -s.
    if (kase === 'dat' && !/[ns]$/.test(base)) return `${base}n`;
    return base;
  }
  if (kase === 'gen' && (gender === 'm' || gender === 'n')) {
    // -es after a sibilant or a single syllable, -s otherwise. Both are accepted
    // in practice; this picks the commoner one.
    return /(?:s|ß|x|z|sch)$/.test(noun) || noun.length <= 5 ? `${noun}es` : `${noun}s`;
  }
  return noun;
}

export function buildNounPhrase(spec: NounPhraseSpec): NounPhrase {
  const slot: Slot = spec.number === 'pl' ? 'pl' : spec.gender;
  const kind = determinerKind(spec.determiner);
  const declension = declineAdjective(kind, spec.case, slot);

  const determiner = spec.determiner
    ? determinerForm(spec.determiner, spec.case, slot)
    : '';
  const adjective = spec.adjective + declension.ending;
  const noun = declineNoun(spec.noun, spec.gender, spec.number, spec.case, spec.plural);

  return {
    text: [determiner, adjective, noun].filter(Boolean).join(' '),
    parts: { determiner, adjective, noun },
    declension,
    slot,
  };
}

/**
 * The full reference grid — the table the teaching deliberately avoids.
 *
 * It exists because a reference page the learner can *choose* to open is
 * genuinely useful, and because generating it from the same rule the drills use
 * is proof that the rule and the table agree. It must never be the first thing
 * shown.
 */
export function referenceGrid(kind: DeterminerKind): Record<Case, Record<Slot, string>> {
  const grid = {} as Record<Case, Record<Slot, string>>;
  for (const kase of CASES) {
    grid[kase] = {} as Record<Slot, string>;
    for (const slot of SLOTS) {
      grid[kase][slot] = declineAdjective(kind, kase, slot).ending;
    }
  }
  return grid;
}

/** Every ending that could plausibly be typed, for scoring a wrong answer. */
export const POSSIBLE_ENDINGS = ['e', 'en', 'er', 'em', 'es'] as const;

export interface EndingDiagnosis {
  correct: boolean;
  expected: string;
  /** What went wrong in terms of the signal, not in terms of the table. */
  problem: 'none' | 'duplicate-signal' | 'missing-signal' | 'wrong-signal';
  message: string;
}

/**
 * Explains a wrong ending as a SIGNAL error, which is the only framing that
 * generalises. "You used -en where -er belongs" teaches nothing; "the article
 * is bare here, so the adjective has to carry the signal and it did not" is the
 * rule restated on the learner's own mistake.
 */
export function diagnoseEnding(
  kind: DeterminerKind,
  kase: Case,
  slot: Slot,
  answer: string,
): EndingDiagnosis {
  const target = declineAdjective(kind, kase, slot);
  const given = answer.trim().toLowerCase().replace(/^-/, '');

  if (given === target.ending) {
    return { correct: true, expected: target.ending, problem: 'none', message: target.why };
  }

  const strongEnding = STRONG[kase][slot];
  const weakEnding = WEAK[kase][slot];

  if (target.strength === 'weak' && given === strongEnding) {
    return {
      correct: false,
      expected: target.ending,
      problem: 'duplicate-signal',
      message:
        'The signal is already on the article, and this ending repeats it. A noun phrase shows gender and case exactly once — so the adjective goes flat here.',
    };
  }

  if (target.strength === 'strong' && given === weakEnding) {
    return {
      correct: false,
      expected: target.ending,
      problem: 'missing-signal',
      message:
        kind === 'none'
          ? 'Nothing else in this phrase shows gender or case, so the adjective has to. A flat ending leaves the phrase unmarked.'
          : 'This ein-word is bare here, so it shows nothing. The adjective has to carry the signal instead.',
    };
  }

  return {
    correct: false,
    expected: target.ending,
    problem: 'wrong-signal',
    message: `${target.why.charAt(0).toUpperCase()}${target.why.slice(1)}.`,
  };
}
