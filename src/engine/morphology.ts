/**
 * The Compound Splitter and the prefix machinery (SPEC §3.3a, §3.3b).
 *
 * The one idea this file exists to make operational: **the head is always
 * last**, and it carries the gender and the part of speech. A learner who can
 * find the head never has to learn a compound's gender, and German has an
 * unbounded number of compounds.
 */
import type {
  Compound,
  CompoundPart,
  Gender,
  PrefixEntry,
  PrefixVerb,
  StemEntry,
} from '../types';

export interface MorphologyIndex {
  compounds: Compound[];
  prefixes: PrefixEntry[];
  stems: StemEntry[];
  prefixVerbs: PrefixVerb[];
}

// ---------------------------------------------------------------------------
// Decomposition
// ---------------------------------------------------------------------------

/** Surface letters a part contributes, without its authoring hyphens. */
export function partSurface(text: string): string {
  return text.replace(/^-/, '').replace(/-$/, '');
}

export function headOf(compound: Compound): CompoundPart | undefined {
  return compound.parts[compound.headIndex];
}

/** The head as a plain word for lookups, e.g. "Schuh" or "keit". */
export function headWord(compound: Compound): string {
  const head = headOf(compound);
  return head ? partSurface(head.text) : '';
}

/** The head as it should be shown: a suffix keeps its hyphen, "-keit". */
export function headLabel(compound: Compound): string {
  return headOf(compound)?.text ?? '';
}

export function buildDecomposer(compounds: readonly Compound[]) {
  const byWord = new Map<string, Compound>();
  for (const compound of compounds) byWord.set(compound.word.toLowerCase(), compound);
  return (word: string): Compound | undefined => byWord.get(word.trim().toLowerCase());
}

/**
 * Gender of a bare head word, learned from every compound that uses it.
 *
 * "Haus" is not in any suffix rule, but ten compounds in the corpus end in it
 * and all ten are neuter — so the corpus knows das Haus without anyone having
 * stated it. A head whose compounds disagree is left out rather than guessed.
 */
export function buildHeadGenderIndex(compounds: readonly Compound[]): Map<string, Gender> {
  const votes = new Map<string, Set<Gender>>();
  for (const compound of compounds) {
    const head = headOf(compound);
    if (head?.type !== 'stem') continue;
    const key = partSurface(head.text).toLowerCase();
    const set = votes.get(key) ?? new Set<Gender>();
    set.add(compound.gender);
    votes.set(key, set);
  }

  const index = new Map<string, Gender>();
  for (const [word, genders] of votes) {
    const only = [...genders];
    if (only.length === 1 && only[0]) index.set(word, only[0]);
  }
  return index;
}

// ---------------------------------------------------------------------------
// Building compounds back up — the Fugen-s drill
// ---------------------------------------------------------------------------

/**
 * Joins parts into the compound as German actually writes it: one word, with a
 * capital only at the very front. `Hand` + `Schuh` is `Handschuh`, not
 * `HandSchuh` — which is exactly the mistake an English speaker makes, and
 * exactly what the build drill has to accept or reject.
 */
export function joinParts(parts: readonly CompoundPart[]): string {
  const raw = parts
    .map((part, index) => {
      const surface = partSurface(part.text);
      return index === 0 ? surface : surface.toLowerCase();
    })
    .join('');
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** The linking element between two parts, or '' when they simply abut. */
export function linkerAfter(parts: readonly CompoundPart[], index: number): string {
  const next = parts[index + 1];
  return next?.type === 'linker' ? next.text : '';
}

/** The parts a learner has to assemble, with linkers stripped out. */
export function meaningfulParts(compound: Compound): CompoundPart[] {
  return compound.parts.filter((part) => part.type !== 'linker');
}

/** Every linker used in a compound, in order. */
export function linkersOf(compound: Compound): string[] {
  return compound.parts.filter((part) => part.type === 'linker').map((part) => part.text);
}

// ---------------------------------------------------------------------------
// Prefix verbs
// ---------------------------------------------------------------------------

export interface MatrixCell {
  prefix: string;
  stem: string;
  verbs: PrefixVerb[];
}

/**
 * The prefix × stem grid. Cells with no verb stay empty on purpose — SPEC §3.3b
 * asks for the gaps to be visible, because "this combination does not exist" is
 * information too.
 */
export function buildMatrix(
  prefixes: readonly PrefixEntry[],
  stems: readonly StemEntry[],
  verbs: readonly PrefixVerb[],
): MatrixCell[][] {
  const byKey = new Map<string, PrefixVerb[]>();
  for (const verb of verbs) {
    const key = `${verb.prefix}|${verb.stem}`;
    byKey.set(key, [...(byKey.get(key) ?? []), verb]);
  }
  return prefixes.map((prefix) =>
    stems.map((stem) => ({
      prefix: prefix.id,
      stem: stem.id,
      verbs: byKey.get(`${prefix.id}|${stem.id}`) ?? [],
    })),
  );
}

/**
 * Stems where one prefix gives two different verbs distinguished only by
 * stress: ÜBERsetzen vs überSETZen. These are the whole reason über-, um- and
 * durch- get their own category.
 */
export function stressPairs(verbs: readonly PrefixVerb[]): PrefixVerb[][] {
  const byKey = new Map<string, PrefixVerb[]>();
  for (const verb of verbs) {
    const key = `${verb.prefix}|${verb.stem}`;
    byKey.set(key, [...(byKey.get(key) ?? []), verb]);
  }
  return [...byKey.values()]
    .filter((group) => group.length > 1)
    .map((group) => [...group].sort((a, b) => (a.separable === b.separable ? 0 : a.separable ? -1 : 1)));
}

export interface StressedForm {
  /** The prefix, e.g. "über". */
  prefix: string;
  /** Everything after it, e.g. "setzen". */
  rest: string;
  /** Which half the learner should hit hard. */
  stressed: 'prefix' | 'stem';
}

/** Splits a prefix verb for stress rendering: ÜBER·setzen vs über·SETZEN. */
export function stressedForm(verb: PrefixVerb): StressedForm {
  const bare = verb.verb.replace(/^sich\s+/, '');
  const prefix = bare.slice(0, verb.prefix.length);
  return {
    prefix,
    rest: bare.slice(verb.prefix.length),
    // Separable prefixes always carry the stress; that is the same fact as
    // separability, seen from the other side.
    stressed: verb.stress ?? (verb.separable ? 'prefix' : 'stem'),
  };
}

/**
 * Removes the separated prefix from the end of a main clause, leaving the gap
 * the learner has to fill. Returns undefined when the example is not in fact
 * separated, which the content validator already forbids.
 */
export function stripFinalPrefix(
  example: string,
  prefix: string,
): { stem: string; punctuation: string } | undefined {
  const match = /^(.*?)\s+(\S+?)([.!?…]*)$/.exec(example.trim());
  if (!match) return undefined;
  const [, head, lastWord, punctuation] = match;
  if (!head || lastWord?.toLowerCase() !== prefix.toLowerCase()) return undefined;
  return { stem: head, punctuation: punctuation ?? '' };
}
