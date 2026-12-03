/**
 * German word order as a set of checkable rules (SPEC §3.4c).
 *
 * The model is the topological field model, because that is the one that
 * actually explains German rather than describing it:
 *
 *   [ Vorfeld ] [ linke Klammer ] [ Mittelfeld ] [ rechte Klammer ] [ Nachfeld ]
 *      one          finite verb      everything     participle /
 *   constituent                        else         infinitive /
 *                                                   prefix
 *
 * The two brackets are the Satzklammer, and drawing it is the whole point: once
 * you can see that the verb is split around the middle field, V2, verb-final and
 * separable prefixes stop being three rules and become one shape.
 *
 * The validator answers "is this arrangement legal, and if not which rule broke",
 * never "here is the correct answer" — several orders are usually legal, and
 * which one you pick is a rhetorical choice, not a correctness one.
 */
import type { SkillTag } from '../types';

export type ClauseKind = 'main' | 'subordinate' | 'question-yesno' | 'question-w' | 'imperative';

/**
 * What a tile does in the clause. This is the grammar the validator reasons
 * about; the surface string is only for display.
 */
export type TileRole =
  | 'conjunction'      // weil, dass — subordinate clause opener
  | 'finite-verb'
  | 'participle'       // gegangen
  | 'infinitive'       // gehen (with a modal or werden)
  | 'modal-infinitive' // the modal itself in a double infinitive: arbeiten müssen
  | 'separable-prefix' // ab, auf, mit …
  | 'subject'
  | 'object-acc'
  | 'object-dat'
  | 'pronoun-nom'
  | 'pronoun-acc'
  | 'pronoun-dat'
  | 'reflexive'
  | 'negation'         // nicht
  | 'temporal'         // Te
  | 'kausal'           // Ka
  | 'modal-adverb'     // Mo
  | 'lokal'            // Lo
  | 'prep-object'      // auf den Bus — governed by the verb
  | 'w-word';          // wann, warum …

export interface Tile {
  id: string;
  text: string;
  role: TileRole;
}

export type Field = 'vorfeld' | 'left-bracket' | 'mittelfeld' | 'right-bracket' | 'nachfeld';

export interface FieldAssignment {
  field: Field;
  tiles: Tile[];
}

export interface Violation {
  rule: SkillTag;
  /** Short label for the shake message. */
  label: string;
  /** One sentence naming the mechanism, never just "wrong". */
  message: string;
  /** Tile ids the violation points at, for highlighting. */
  tileIds: string[];
}

const NONFINITE: readonly TileRole[] = [
  'participle',
  'infinitive',
  'modal-infinitive',
  'separable-prefix',
];

const PRONOUNS: readonly TileRole[] = ['pronoun-nom', 'pronoun-acc', 'pronoun-dat', 'reflexive'];

/** TeKaMoLo, in order. Index is the rank. */
const TEKAMOLO: readonly TileRole[] = ['temporal', 'kausal', 'modal-adverb', 'lokal'];

export function isNonfinite(role: TileRole): boolean {
  return NONFINITE.includes(role);
}

export function isPronoun(role: TileRole): boolean {
  return PRONOUNS.includes(role);
}

/**
 * Splits an ordered tile list into the topological fields. This is derived from
 * the arrangement rather than declared, so the UI can draw the bracket around
 * whatever the learner has actually built — including a wrong build.
 */
export function assignFields(tiles: readonly Tile[], kind: ClauseKind): FieldAssignment[] {
  const finiteIndex = tiles.findIndex((tile) => tile.role === 'finite-verb');
  const conjunctionIndex = tiles.findIndex((tile) => tile.role === 'conjunction');

  if (kind === 'subordinate') {
    // The conjunction fills the left bracket; the finite verb closes the right.
    const head = conjunctionIndex >= 0 ? [tiles[conjunctionIndex]!] : [];
    const rest = tiles.filter((_, index) => index !== conjunctionIndex);
    const tailStart = rest.findIndex((tile) => isNonfinite(tile.role) || tile.role === 'finite-verb');
    const middle = tailStart >= 0 ? rest.slice(0, tailStart) : rest;
    const tail = tailStart >= 0 ? rest.slice(tailStart) : [];
    return [
      { field: 'vorfeld', tiles: [] },
      { field: 'left-bracket', tiles: head },
      { field: 'mittelfeld', tiles: middle },
      { field: 'right-bracket', tiles: tail },
      { field: 'nachfeld', tiles: [] },
    ];
  }

  if (finiteIndex < 0) {
    return [
      { field: 'vorfeld', tiles: [] },
      { field: 'left-bracket', tiles: [] },
      { field: 'mittelfeld', tiles: [...tiles] },
      { field: 'right-bracket', tiles: [] },
      { field: 'nachfeld', tiles: [] },
    ];
  }

  const vorfeld = tiles.slice(0, finiteIndex);
  const after = tiles.slice(finiteIndex + 1);
  // The right bracket is the trailing run of non-finite parts.
  let bracketStart = after.length;
  while (bracketStart > 0 && isNonfinite(after[bracketStart - 1]!.role)) bracketStart--;

  return [
    { field: 'vorfeld', tiles: vorfeld },
    { field: 'left-bracket', tiles: [tiles[finiteIndex]!] },
    { field: 'mittelfeld', tiles: after.slice(0, bracketStart) },
    { field: 'right-bracket', tiles: after.slice(bracketStart) },
    { field: 'nachfeld', tiles: [] },
  ];
}

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

function checkV2(tiles: readonly Tile[], kind: ClauseKind): Violation[] {
  if (kind !== 'main' && kind !== 'question-w') return [];
  const finiteIndex = tiles.findIndex((tile) => tile.role === 'finite-verb');
  if (finiteIndex < 0) return [];

  if (finiteIndex === 1) return [];

  const finite = tiles[finiteIndex]!;
  if (finiteIndex === 0) {
    return [
      {
        rule: 'order.v2',
        label: 'V2',
        message:
          'A statement needs exactly one constituent before the finite verb. With nothing in front of it this reads as a yes/no question.',
        tileIds: [finite.id],
      },
    ];
  }
  return [
    {
      rule: 'order.v2',
      label: 'V2',
      message: `The finite verb has to be the second constituent — there ${
        finiteIndex === 2 ? 'are two things' : `are ${finiteIndex} things`
      } in front of it. Only one may go in the Vorfeld.`,
      tileIds: [finite.id, ...tiles.slice(0, finiteIndex).map((tile) => tile.id)],
    },
  ];
}

function checkYesNoQuestion(tiles: readonly Tile[], kind: ClauseKind): Violation[] {
  if (kind !== 'question-yesno') return [];
  const finiteIndex = tiles.findIndex((tile) => tile.role === 'finite-verb');
  if (finiteIndex <= 0) return [];
  return [
    {
      rule: 'order.v2',
      label: 'V1',
      message: 'A yes/no question puts the finite verb first, with an empty Vorfeld.',
      tileIds: [tiles[finiteIndex]!.id],
    },
  ];
}

/**
 * The double-infinitive exception, and it is a real exception rather than a
 * quirk: with a modal in the perfect, the finite `haben` moves in FRONT of the
 * two infinitives instead of standing last — `…, weil ich habe arbeiten müssen`.
 */
function hasDoubleInfinitive(tiles: readonly Tile[]): boolean {
  return (
    tiles.some((tile) => tile.role === 'modal-infinitive') &&
    tiles.some((tile) => tile.role === 'infinitive')
  );
}

function checkVerbFinal(tiles: readonly Tile[], kind: ClauseKind): Violation[] {
  if (kind !== 'subordinate') return [];
  const finiteIndex = tiles.findIndex((tile) => tile.role === 'finite-verb');
  if (finiteIndex < 0) return [];
  const finite = tiles[finiteIndex]!;

  if (hasDoubleInfinitive(tiles)) {
    // Expected: … habe arbeiten müssen. The finite verb sits immediately before
    // the infinitive pair, which are the last two tiles.
    const tail = tiles.slice(finiteIndex + 1);
    const isPair =
      tail.length === 2 &&
      tail[0]?.role === 'infinitive' &&
      tail[1]?.role === 'modal-infinitive';
    if (isPair) return [];
    return [
      {
        rule: 'order.verb-final',
        label: 'Double infinitive',
        message:
          'With a modal in the perfect the finite verb does NOT go last: it jumps in front of the two infinitives — “…, weil ich habe arbeiten müssen”.',
        tileIds: [finite.id, ...tail.map((tile) => tile.id)],
      },
    ];
  }

  if (finiteIndex === tiles.length - 1) return [];
  return [
    {
      rule: 'order.verb-final',
      label: 'Verb-final',
      message:
        'A subordinating conjunction sends the finite verb to the very end of its clause.',
      tileIds: [finite.id],
    },
  ];
}

function checkConjunctionFirst(tiles: readonly Tile[], kind: ClauseKind): Violation[] {
  if (kind !== 'subordinate') return [];
  const index = tiles.findIndex((tile) => tile.role === 'conjunction');
  if (index <= 0) return [];
  return [
    {
      rule: 'order.verb-final',
      label: 'Conjunction',
      message: 'The subordinating conjunction opens its clause — it fills the left bracket.',
      tileIds: [tiles[index]!.id],
    },
  ];
}

/**
 * The Satzklammer: non-finite verb parts close the clause. In a main clause they
 * must be the trailing run, with the middle field between them and the finite
 * verb.
 */
function checkBracket(tiles: readonly Tile[], kind: ClauseKind): Violation[] {
  if (kind === 'subordinate') return [];
  const finiteIndex = tiles.findIndex((tile) => tile.role === 'finite-verb');
  if (finiteIndex < 0) return [];

  const violations: Violation[] = [];
  const after = tiles.slice(finiteIndex + 1);
  const firstNonfinite = after.findIndex((tile) => isNonfinite(tile.role));
  if (firstNonfinite < 0) return [];

  const trailing = after.slice(firstNonfinite);
  const stray = trailing.filter((tile) => !isNonfinite(tile.role));
  if (stray.length > 0) {
    const offender = trailing.find((tile) => isNonfinite(tile.role))!;
    violations.push({
      rule: offender.role === 'separable-prefix' ? 'order.separable-prefix' : 'order.v2',
      label: 'Satzklammer',
      message:
        offender.role === 'separable-prefix'
          ? 'The separable prefix closes the bracket, so it goes after everything else in the clause — right at the end.'
          : 'The participle or infinitive closes the bracket and belongs at the very end, after the middle field.',
      tileIds: [offender.id, ...stray.map((tile) => tile.id)],
    });
  }

  // A non-finite part in front of the finite verb is always wrong in a main clause.
  const early = tiles.slice(0, finiteIndex).filter((tile) => isNonfinite(tile.role));
  if (early.length > 0) {
    violations.push({
      rule: 'order.v2',
      label: 'Satzklammer',
      message:
        'The Vorfeld holds one constituent, and the non-finite verb part is not it — it belongs at the end, closing the bracket.',
      tileIds: early.map((tile) => tile.id),
    });
  }

  return violations;
}

/** Within the right bracket: infinitive before the modal in a double infinitive,
 *  participle before the finite auxiliary elsewhere. */
function checkBracketInternalOrder(tiles: readonly Tile[]): Violation[] {
  const infinitive = tiles.findIndex((tile) => tile.role === 'infinitive');
  const modal = tiles.findIndex((tile) => tile.role === 'modal-infinitive');
  if (infinitive < 0 || modal < 0) return [];
  if (infinitive < modal) return [];
  return [
    {
      rule: 'order.verb-final',
      label: 'Double infinitive',
      message: 'The full verb comes first and the modal last: “arbeiten müssen”, not “müssen arbeiten”.',
      tileIds: [tiles[modal]!.id, tiles[infinitive]!.id],
    },
  ];
}

/** TeKaMoLo inside the middle field. */
function checkTeKaMoLo(fields: readonly FieldAssignment[]): Violation[] {
  const middle = fields.find((field) => field.field === 'mittelfeld')?.tiles ?? [];
  const ranked = middle
    .map((tile, index) => ({ tile, index, rank: TEKAMOLO.indexOf(tile.role) }))
    .filter((entry) => entry.rank >= 0);

  for (let i = 1; i < ranked.length; i++) {
    const previous = ranked[i - 1]!;
    const current = ranked[i]!;
    if (current.rank < previous.rank) {
      const names = ['temporal', 'causal', 'modal', 'local'];
      return [
        {
          rule: 'order.tekamolo',
          label: 'TeKaMoLo',
          message: `Adverbials in the middle field run Te-Ka-Mo-Lo: time, then reason, then manner, then place. “${current.tile.text}” is ${names[current.rank]} and belongs before “${previous.tile.text}”, which is ${names[previous.rank]}.`,
          tileIds: [current.tile.id, previous.tile.id],
        },
      ];
    }
  }
  return [];
}

/**
 * Pronouns move left, and among themselves they run accusative before dative —
 * the opposite of the noun order. `Ich gebe dem Mann das Buch` but
 * `Ich gebe es ihm`.
 */
function checkPronounOrder(fields: readonly FieldAssignment[]): Violation[] {
  const middle = fields.find((field) => field.field === 'mittelfeld')?.tiles ?? [];
  const violations: Violation[] = [];

  const accIndex = middle.findIndex((tile) => tile.role === 'pronoun-acc');
  const datIndex = middle.findIndex((tile) => tile.role === 'pronoun-dat');
  if (accIndex >= 0 && datIndex >= 0 && datIndex < accIndex) {
    violations.push({
      rule: 'order.pronoun',
      label: 'Pronoun order',
      message:
        'Two pronouns run accusative before dative — “Ich gebe es ihm”. That is the reverse of the noun order “dem Mann das Buch”, and it is the reversal that catches everyone.',
      tileIds: [middle[datIndex]!.id, middle[accIndex]!.id],
    });
  }

  // Nouns: dative before accusative.
  const nounDat = middle.findIndex((tile) => tile.role === 'object-dat');
  const nounAcc = middle.findIndex((tile) => tile.role === 'object-acc');
  if (nounDat >= 0 && nounAcc >= 0 && nounAcc < nounDat) {
    violations.push({
      rule: 'order.pronoun',
      label: 'Object order',
      message:
        'Two noun objects run dative before accusative — “Ich gebe dem Mann das Buch”.',
      tileIds: [middle[nounAcc]!.id, middle[nounDat]!.id],
    });
  }

  // A pronoun after a full noun phrase in the middle field is marked at best.
  const firstPronoun = middle.findIndex((tile) => isPronoun(tile.role));
  const firstNoun = middle.findIndex(
    (tile) => tile.role === 'object-acc' || tile.role === 'object-dat',
  );
  if (firstPronoun >= 0 && firstNoun >= 0 && firstNoun < firstPronoun) {
    violations.push({
      rule: 'order.pronoun',
      label: 'Pronouns move left',
      message:
        'Pronouns push to the front of the middle field, ahead of any full noun phrase — “Ich habe es dem Mann gegeben”.',
      tileIds: [middle[firstPronoun]!.id, middle[firstNoun]!.id],
    });
  }

  return violations;
}

/** `nicht` sits late — after the objects and time, before the bracket. */
function checkNegation(fields: readonly FieldAssignment[]): Violation[] {
  const middle = fields.find((field) => field.field === 'mittelfeld')?.tiles ?? [];
  const negation = middle.findIndex((tile) => tile.role === 'negation');
  if (negation < 0) return [];
  const laterObject = middle.findIndex(
    (tile, index) =>
      index > negation && (tile.role === 'object-acc' || tile.role === 'object-dat' || isPronoun(tile.role)),
  );
  if (laterObject < 0) return [];
  return [
    {
      rule: 'order.tekamolo',
      label: 'nicht',
      message:
        'Sentence negation comes late in the middle field — after the objects, just before the closing bracket.',
      tileIds: [middle[negation]!.id, middle[laterObject]!.id],
    },
  ];
}

export interface OrderCheck {
  valid: boolean;
  violations: Violation[];
  fields: FieldAssignment[];
}

export function validateOrder(tiles: readonly Tile[], kind: ClauseKind): OrderCheck {
  const fields = assignFields(tiles, kind);
  const violations = [
    ...checkConjunctionFirst(tiles, kind),
    ...checkV2(tiles, kind),
    ...checkYesNoQuestion(tiles, kind),
    ...checkVerbFinal(tiles, kind),
    ...checkBracket(tiles, kind),
    ...checkBracketInternalOrder(tiles),
    ...checkTeKaMoLo(fields),
    ...checkPronounOrder(fields),
    ...checkNegation(fields),
  ];

  return { valid: violations.length === 0, violations, fields };
}

/**
 * All legal arrangements, used by the "front a different element" challenge.
 *
 * Word order is a rhetorical choice, not a single correct answer, so the drill
 * has to know every legal option rather than one blessed one. Enumerating over
 * permutations is fine here: a clause tile set is small, and the search is
 * capped.
 */
export function legalFrontings(tiles: readonly Tile[], kind: ClauseKind): Tile[][] {
  if (kind !== 'main') return [];
  const finite = tiles.find((tile) => tile.role === 'finite-verb');
  if (!finite) return [];

  const rest = tiles.filter((tile) => tile.id !== finite.id);
  const canFront = rest.filter(
    (tile) => !isNonfinite(tile.role) && tile.role !== 'conjunction',
  );

  const out: Tile[][] = [];
  for (const front of canFront) {
    const middle = rest.filter((tile) => tile.id !== front.id && !isNonfinite(tile.role));
    const bracket = rest.filter((tile) => isNonfinite(tile.role));
    const candidate = [front, finite, ...middle, ...bracket];
    if (validateOrder(candidate, kind).valid) out.push(candidate);
  }
  return out;
}

export function renderTiles(tiles: readonly Tile[]): string {
  return tiles.map((tile) => tile.text).join(' ');
}
