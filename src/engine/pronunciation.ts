/**
 * Classifying what a listening or speaking error actually was (SPEC §3.6).
 *
 * Dictation and pronunciation scoring both produce the same raw material — a
 * target string and what the learner produced — and both need the same question
 * answered: which SOUND was missed? "You wrote Madchen for Mädchen" is a typo
 * report; "you did not hear the umlaut" is a diagnosis, and it is the one that
 * routes to the right drill.
 *
 * Every rule here fires on a PAIR of words, never on a single word, because none
 * of these classes is visible in isolation — `Rat` is only evidence of final
 * devoicing when the target was `Rad`.
 */
import { bareKey, levenshtein, strictKey } from './normalize';
import type { SkillTag } from '../types';

export type PronClass = Extract<SkillTag, `pron.${string}`>;

export interface PronFinding {
  tag: PronClass;
  expected: string;
  actual: string;
  /** One line naming the mechanism, shown verbatim in feedback. */
  why: string;
}

const UMLAUTS = /[äöüÄÖÜ]/;

/** ä→a etc. without touching anything else. */
function foldUmlautsOnly(word: string): string {
  return word
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u')
    .replace(/Ä/g, 'A').replace(/Ö/g, 'O').replace(/Ü/g, 'U');
}

/** Final obstruents that German devoices: -b -d -g -s -v. */
const DEVOICING: Record<string, string> = { b: 'p', d: 't', g: 'k', v: 'f' };

function endsDevoiced(expected: string, actual: string): boolean {
  const e = expected.toLowerCase();
  const a = actual.toLowerCase();
  if (e.length !== a.length || e.length === 0) return false;
  const lastE = e.at(-1) ?? '';
  const lastA = a.at(-1) ?? '';
  if (e.slice(0, -1) !== a.slice(0, -1)) return false;
  // The learner wrote the sound they HEARD (t) where the spelling is voiced (d).
  return DEVOICING[lastE] === lastA || DEVOICING[lastA] === lastE;
}

/**
 * Vowel-length spellings. German marks length with a doubled vowel (Staat), a
 * silent h (Zahl), or `ie` (Miete); shortness with a doubled consonant (Stadt,
 * offen, Mitte). All of these are the same contrast from the spelling side.
 */
function isLengthPair(expected: string, actual: string): boolean {
  const e = expected.toLowerCase();
  const a = actual.toLowerCase();
  if (e === a) return false;

  const collapse = (word: string): string =>
    word
      // Length markers: ie, silent h, doubled vowel.
      .replace(/ie/g, 'i')
      .replace(/([aeiou])h/g, '$1')
      .replace(/([aeiou])\1/g, '$1')
      // Shortening markers. A doubled consonant is the obvious one, but German
      // also shortens with a cluster — Stadt against Staat turns on `dt`, and
      // without these three the commonest length pair in the language does not
      // classify at all.
      .replace(/dt/g, 't')
      .replace(/ck/g, 'k')
      .replace(/tz/g, 'z')
      .replace(/([bcdfgklmnprstz])\1/g, '$1');

  return collapse(e) === collapse(a);
}

/** ich-Laut vs ach-Laut vs sch — the same grapheme, three different sounds. */
function isChPair(expected: string, actual: string): boolean {
  const e = expected.toLowerCase();
  const a = actual.toLowerCase();
  if (e === a) return false;
  if (!/ch|sch|k|sh/.test(e) && !/ch|sch|k|sh/.test(a)) return false;
  const collapse = (word: string): string =>
    word.replace(/sch/g, 'C').replace(/ch/g, 'C').replace(/sh/g, 'C').replace(/k/g, 'C');
  return collapse(e) === collapse(a);
}

/**
 * R-vocalisation: word-final -er is a vowel in German, not a consonant, so it is
 * routinely heard and written as -a. Also covers a dropped r before a consonant.
 */
function isRPair(expected: string, actual: string): boolean {
  const e = expected.toLowerCase();
  const a = actual.toLowerCase();
  if (e === a) return false;
  const collapse = (word: string): string =>
    word.replace(/er\b/g, 'A').replace(/a\b/g, 'A').replace(/r(?=[^aeiou]|$)/g, '');
  return collapse(e) === collapse(a);
}

/**
 * Classifies one expected/actual word pair. Returns null when the difference is
 * not a sound contrast this app can name — a wrong word is a vocabulary problem,
 * not a pronunciation one, and mislabelling it would send the learner to the
 * wrong drill.
 *
 * Order matters. Umlaut is checked first because ä/a is also a length contrast
 * in some pairs, and "you missed the umlaut" is the more actionable of the two.
 * Final devoicing beats the generic length rule for the same reason.
 */
export function classifyPronPair(expected: string, actual: string): PronFinding | null {
  const e = expected.trim();
  const a = actual.trim();
  if (e.length === 0 || a.length === 0) return null;
  if (strictKey(e) === strictKey(a)) return null;

  const base = { expected: e, actual: a };

  // 1. Umlaut. Only when folding the umlauts makes the words identical, so
  //    "Mädchen"/"Madchen" fires and "Mädchen"/"Mandel" does not.
  if (UMLAUTS.test(e) !== UMLAUTS.test(a) && foldUmlautsOnly(e).toLowerCase() === foldUmlautsOnly(a).toLowerCase()) {
    return {
      ...base,
      tag: 'pron.umlaut',
      why: 'the umlaut is a different vowel, not a decoration — ä/ö/ü change the word',
    };
  }

  // 2. Final devoicing.
  if (endsDevoiced(e, a)) {
    return {
      ...base,
      tag: 'pron.final-devoicing',
      why: 'German devoices b/d/g at the end of a word, so Rad and Rat sound identical — the spelling comes from the plural (Räder, not *Räter)',
    };
  }

  // 3. Vowel length.
  if (isLengthPair(e, a)) {
    return {
      ...base,
      tag: 'pron.vowel-length',
      why: 'vowel length is phonemic: a doubled vowel, ie, or a silent h means long; a doubled consonant means short',
    };
  }

  // 4. ch.
  if (isChPair(e, a)) {
    return {
      ...base,
      tag: 'pron.ch-laut',
      why: 'ch is the soft ich-Laut after i/e/ä/ö/ü and consonants, the hard ach-Laut after a/o/u — and sch is neither',
    };
  }

  // 5. r.
  if (isRPair(e, a)) {
    return {
      ...base,
      tag: 'pron.r',
      why: 'final -er is a vowel in German, close to a short "a" — it is not the English r',
    };
  }

  return null;
}

/** Classifies a whole answer, one finding per mismatched word pair. */
export function classifyPronunciation(
  expectedWords: readonly string[],
  actualWords: readonly string[],
): PronFinding[] {
  const out: PronFinding[] = [];
  const limit = Math.min(expectedWords.length, actualWords.length);
  for (let i = 0; i < limit; i++) {
    const finding = classifyPronPair(expectedWords[i] ?? '', actualWords[i] ?? '');
    if (finding) out.push(finding);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sentence stress and glottal stops (SPEC §3.6 requirement 5)
// ---------------------------------------------------------------------------

export interface ProsodyMark {
  /** Offset into the sentence. */
  start: number;
  end: number;
  word: string;
  kind: 'stress' | 'glottal';
  why: string;
}

/**
 * Function words that are unstressed unless contrasted. Sentence stress in
 * German falls on the last content word of the clause by default, and this list
 * is what makes "last content word" computable.
 */
const UNSTRESSED = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'eines',
  'ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr', 'man', 'sich', 'mich', 'dir', 'mir', 'ihm', 'ihn',
  'und', 'oder', 'aber', 'denn', 'dass', 'weil', 'wenn', 'als', 'ob', 'zu', 'zum', 'zur',
  'in', 'im', 'an', 'am', 'auf', 'aus', 'bei', 'mit', 'nach', 'von', 'vom', 'für', 'um', 'über',
  'ist', 'sind', 'war', 'hat', 'haben', 'wird', 'werden', 'hab', 'bin', 'bist',
  'nicht', 'auch', 'noch', 'nur', 'schon', 'sehr', 'so', 'da', 'es',
]);

/** Vowel-initial syllables take a hard glottal onset in German — this is what
 *  stops "ein Eis" running together into "einais". */
const VOWEL_START = /^[aeiouäöüAEIOUÄÖÜ]/;

/**
 * Marks where the sentence stress falls and where a glottal stop is required.
 * Both are approximations from orthography — real stress depends on what is
 * being contrasted — and the UI says so.
 */
export function prosodyMarks(sentence: string): ProsodyMark[] {
  const marks: ProsodyMark[] = [];
  const pattern = /[\p{L}][\p{L}\p{M}'’-]*/gu;
  const words: { text: string; start: number; end: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(sentence)) !== null) {
    words.push({ text: match[0], start: match.index, end: match.index + match[0].length });
  }

  for (const word of words) {
    if (VOWEL_START.test(word.text)) {
      marks.push({
        ...word,
        word: word.text,
        kind: 'glottal',
        why: 'a vowel-initial syllable starts with a hard glottal onset — the words do not run together',
      });
    }
  }

  // Default sentence stress: the last content word before the final verb or the
  // end of the clause.
  const content = words.filter((word) => !UNSTRESSED.has(word.text.toLowerCase()));
  const stressed = content.at(-1);
  if (stressed) {
    marks.push({
      ...stressed,
      word: stressed.text,
      kind: 'stress',
      why: 'default sentence stress falls on the last content word — move it only to contrast something',
    });
  }

  return marks.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------------------
// Transcript scoring
// ---------------------------------------------------------------------------

export interface TranscriptToken {
  expected: string;
  actual?: string;
  ok: boolean;
  finding?: PronFinding;
}

export interface TranscriptScore {
  tokens: TranscriptToken[];
  matched: number;
  total: number;
  ratio: number;
  findings: PronFinding[];
}

/**
 * Aligns an ASR transcript against the target. Deliberately generous: browser
 * speech recognition invents punctuation, normalises numbers and drops short
 * function words, so a strict comparison would report failures the speaker did
 * not commit. SPEC §3.6 is explicit that this must never discourage with a fake
 * score, and the honest way to honour that is to under-report errors.
 */
export function scoreTranscript(target: string, transcript: string): TranscriptScore {
  const split = (text: string): string[] =>
    text
      .split(/[^\p{L}\p{N}äöüßÄÖÜ]+/u)
      .map((word) => word.trim())
      .filter(Boolean);

  const expected = split(target);
  const actual = split(transcript);
  const remaining = [...actual];
  const tokens: TranscriptToken[] = [];
  const findings: PronFinding[] = [];

  for (const word of expected) {
    // Nearest surviving candidate, so a dropped word does not shift everything.
    let bestIndex = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    remaining.slice(0, 3).forEach((candidate, index) => {
      const distance = levenshtein(bareKey(word), bareKey(candidate));
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });

    // Generous on purpose. A substitution has to be ACCEPTED as the same slot
    // before it can be diagnosed, and the interesting substitutions are two
    // edits away — Vater/Vata is exactly the r-vocalisation this module exists
    // to catch. `ok` below still demands a near-exact match, so widening this
    // buys diagnosis without inflating the match count.
    const tolerance = Math.max(2, Math.ceil(word.length / 3));
    if (bestIndex >= 0 && bestDistance <= tolerance) {
      const candidate = remaining[bestIndex]!;
      remaining.splice(0, bestIndex + 1);
      const exact = strictKey(word) === strictKey(candidate);
      const finding = exact ? null : classifyPronPair(word, candidate);
      if (finding) findings.push(finding);
      tokens.push({
        expected: word,
        actual: candidate,
        ok: exact || bestDistance <= 1,
        ...(finding ? { finding } : {}),
      });
    } else {
      tokens.push({ expected: word, ok: false });
    }
  }

  const matched = tokens.filter((token) => token.ok).length;
  return {
    tokens,
    matched,
    total: tokens.length,
    ratio: tokens.length > 0 ? matched / tokens.length : 0,
    findings,
  };
}
