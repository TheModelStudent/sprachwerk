/**
 * The Wechselpräposition sandbox engine (SPEC §3.4a).
 *
 * The learner drags a thing and the sentence writes itself. Everything here is
 * in service of one contrast:
 *
 *   wohin?  Ich lege das Buch  in die Schachtel.   (accusative — it moved)
 *   wo?     Das Buch liegt     in der Schachtel.   (dative — it is there)
 *
 * Same preposition, same objects, different case, and the ONLY thing that
 * changed is whether something moved. No table can show that; a room can.
 */
import { determinerForm, declineNoun, type Case } from './declension';
import type {
  SandboxContainer,
  SandboxObject,
  WechselPreposition,
  WechselVerbPair,
} from '../types';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const centre = (rect: Rect): { x: number; y: number } => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

/**
 * Reads a spatial relation off the geometry and turns it into a preposition.
 *
 * Order matters: "inside" has to be tested before "on top", because a thing
 * sitting in a box is also, geometrically, above the box's floor.
 */
export function relationFor(
  object: Rect,
  container: Rect,
  supported: readonly string[],
): string | null {
  const objectCentre = centre(object);
  const has = (id: string): boolean => supported.includes(id);

  const insideX = objectCentre.x >= container.x && objectCentre.x <= container.x + container.width;
  const insideY = objectCentre.y >= container.y && objectCentre.y <= container.y + container.height;

  if (insideX && insideY) {
    // Inside the footprint. A container you can put things IN wins; otherwise
    // resting on it is the sensible reading.
    if (has('in')) return 'in';
    if (has('auf')) return 'auf';
    if (has('an')) return 'an';
    return supported[0] ?? null;
  }

  const above = objectCentre.y < container.y;
  const below = objectCentre.y > container.y + container.height;
  const left = objectCentre.x < container.x;
  const right = objectCentre.x > container.x + container.width;

  // Vertical relations only count when the object is horizontally over the
  // container — otherwise "above and to the left" reads as "next to".
  if (insideX && above) {
    // Close above a surface is "auf"; well above it is "über".
    const gap = container.y - (object.y + object.height);
    if (gap <= 14 && has('auf')) return 'auf';
    if (has('über')) return 'über';
    if (has('auf')) return 'auf';
  }
  if (insideX && below && has('unter')) return 'unter';

  if ((left || right) && has('neben')) return 'neben';
  if (above && has('über')) return 'über';
  if (below && has('unter')) return 'unter';
  if (has('neben')) return 'neben';
  return supported[0] ?? null;
}

// ---------------------------------------------------------------------------
// Rendering the sentence
// ---------------------------------------------------------------------------

/** ich-form of a weak verb: legen → lege. */
export function firstPerson(infinitive: string): string {
  return `${infinitive.replace(/e?n$/, '')}e`;
}

/** er/sie/es-form: liegen → liegt, sitzen → sitzt. */
export function thirdPerson(infinitive: string): string {
  const stem = infinitive.replace(/e?n$/, '');
  if (/[dt]$/.test(stem)) return `${stem}et`;
  return `${stem}t`;
}

const CONTRACTIONS: Record<string, Record<string, string>> = {
  in: { das: 'ins', dem: 'im' },
  an: { das: 'ans', dem: 'am' },
  auf: { das: 'aufs' },
  über: { das: 'übers' },
  unter: { das: 'unters' },
  vor: { das: 'vors' },
};

export interface RenderedSentence {
  text: string;
  /** The prepositional phrase, so the UI can highlight just that. */
  phrase: string;
  case: Case;
  question: 'wohin?' | 'wo?';
  verb: string;
  preposition: string;
  /** The article that carries the case — the single thing that changed. */
  article: string;
  why: string;
}

function prepositionalPhrase(
  prep: WechselPreposition,
  container: SandboxContainer,
  kase: Case,
): { phrase: string; article: string } {
  const article = determinerForm('der', kase, container.gender);
  const noun = declineNoun(container.noun, container.gender, 'sg', kase);
  const contracted = CONTRACTIONS[prep.id]?.[article];
  if (contracted) {
    return { phrase: `${contracted} ${noun}`, article: contracted };
  }
  return { phrase: `${prep.prep} ${article} ${noun}`, article };
}

/** "Ich lege das Buch in die Schachtel." — something moved. */
export function renderMotion(
  object: SandboxObject,
  container: SandboxContainer,
  prep: WechselPreposition,
  pair: WechselVerbPair,
): RenderedSentence {
  const objectArticle = determinerForm('der', 'acc', object.gender);
  const { phrase, article } = prepositionalPhrase(prep, container, 'acc');
  const verb = firstPerson(pair.motion);
  return {
    text: `Ich ${verb} ${objectArticle} ${object.noun} ${phrase}.`,
    phrase,
    case: 'acc',
    question: 'wohin?',
    verb,
    preposition: prep.prep,
    article,
    why: `wohin? — the ${object.gloss} moves into a new place, so ${prep.prep} takes the accusative.`,
  };
}

const capitalise = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** "Das Buch liegt in der Schachtel." — nothing moved. */
export function renderRest(
  object: SandboxObject,
  container: SandboxContainer,
  prep: WechselPreposition,
  pair: WechselVerbPair,
): RenderedSentence {
  // The article opens the sentence here, so it has to be capitalised — unlike
  // the motion sentence, which starts with "Ich".
  const objectArticle = capitalise(determinerForm('der', 'nom', object.gender));
  const { phrase, article } = prepositionalPhrase(prep, container, 'dat');
  const verb = thirdPerson(pair.rest);
  return {
    text: `${objectArticle} ${object.noun} ${verb} ${phrase}.`,
    phrase,
    case: 'dat',
    question: 'wo?',
    verb,
    preposition: prep.prep,
    article,
    why: `wo? — the ${object.gloss} is already there and nothing moves, so ${prep.prep} takes the dative.`,
  };
}

/**
 * Builds the reverse challenge: a sentence to read, and the placement it
 * describes. This is the half that proves the learner has understood rather
 * than merely watched.
 */
export interface PlacementChallenge {
  sentence: RenderedSentence;
  objectId: string;
  containerId: string;
  prepositionId: string;
  /** True when the sentence describes a movement (accusative). */
  motion: boolean;
}

export function buildChallenge(
  object: SandboxObject,
  container: SandboxContainer,
  prep: WechselPreposition,
  pair: WechselVerbPair,
  motion: boolean,
): PlacementChallenge {
  return {
    sentence: motion
      ? renderMotion(object, container, prep, pair)
      : renderRest(object, container, prep, pair),
    objectId: object.id,
    containerId: container.id,
    prepositionId: prep.id,
    motion,
  };
}
