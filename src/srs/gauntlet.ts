/**
 * The Weak Spot Gauntlet and leech reformulation (SPEC §3.8).
 *
 * Both exist for the same reason: study time is finite and grinding is the
 * cheapest way to waste it. The gauntlet spends a session entirely on what you
 * are measurably worst at; reformulation makes sure a card you cannot answer is
 * replaced rather than repeated.
 */
import { db, type SprachwerkDB } from '../db/schema';
import { topWeakSpots, type SkillStat } from './errorLog';
import { canInterleave, interleave, isNew } from './queue';
import type { ReviewCard, Sentence, SkillTag } from '../types';

export const GAUNTLET_SIZE = 15;
export const GAUNTLET_TAGS = 3;

export interface Gauntlet {
  cards: ReviewCard[];
  /** The tags the session was drawn from, worst first. */
  tags: SkillStat[];
  /** True when no arrangement could avoid two same-tag cards in a row. */
  unavoidableRepeats: boolean;
}

/**
 * A 15-card session drawn entirely from the top-3 failing tags of the last 14
 * days.
 *
 * Cards are taken round-robin across the tags rather than worst-tag-first, so a
 * single dominant weakness cannot fill the whole session — that would be blocked
 * practice, which is exactly what SPEC §3.8 forbids. Suspended cards are
 * excluded: a leech is not a card you should be fighting.
 */
export async function buildGauntlet(
  options: { size?: number; tagCount?: number; days?: number } = {},
  database: SprachwerkDB = db,
  now: Date = new Date(),
): Promise<Gauntlet> {
  const { size = GAUNTLET_SIZE, tagCount = GAUNTLET_TAGS, days = 14 } = options;

  const tags = await topWeakSpots(tagCount, { days }, database, now);
  if (tags.length === 0) return { cards: [], tags: [], unavoidableRepeats: false };

  const all = await database.cards.toArray();
  const eligible = all.filter((card) => !card.suspended);

  // One bucket per weak tag, each ordered so cards that are actually due — the
  // ones with a decaying trace — come before cards that are not.
  const buckets = tags.map((stat) =>
    eligible
      .filter((card) => card.skillTags.includes(stat.skillTag))
      .sort((a, b) => rank(a, now) - rank(b, now)),
  );

  const chosen: ReviewCard[] = [];
  const taken = new Set<string>();
  let progress = true;
  while (chosen.length < size && progress) {
    progress = false;
    for (const bucket of buckets) {
      if (chosen.length >= size) break;
      const next = bucket.find((card) => !taken.has(card.id));
      if (!next) continue;
      taken.add(next.id);
      chosen.push(next);
      progress = true;
    }
  }

  return {
    cards: interleave(chosen),
    tags,
    unavoidableRepeats: !canInterleave(chosen),
  };
}

/** Due first, then new, then not-yet-due — most-decayed memory first. */
function rank(card: ReviewCard, now: Date): number {
  if (isNew(card)) return 1;
  return card.fsrs.due.getTime() <= now.getTime() ? 0 : 2;
}

// ---------------------------------------------------------------------------
// Leech reformulation
// ---------------------------------------------------------------------------

export interface Reformulation {
  /** The suspended card being replaced. */
  leech: ReviewCard;
  leechSentence: Sentence | undefined;
  /** A different card testing the same tag, or null when none exists. */
  replacement: ReviewCard | null;
  replacementSentence: Sentence | undefined;
  tag: SkillTag | undefined;
}

/**
 * Finds an alternative card testing the same skill as a leech.
 *
 * SPEC §3.8: "fighting a broken card is wasted time." The replacement must be a
 * DIFFERENT sentence — reformulating within the same sentence would keep
 * whatever made it unanswerable — and is preferred unseen, because a card you
 * have already failed is not much of an alternative.
 */
export async function findReformulation(
  leech: ReviewCard,
  database: SprachwerkDB = db,
): Promise<Reformulation> {
  const tag = leech.skillTags[0];
  const [sentences, cards] = await Promise.all([
    database.sentences.toArray(),
    database.cards.toArray(),
  ]);
  const byId = new Map(sentences.map((sentence) => [sentence.id, sentence]));

  const candidates = cards.filter(
    (card) =>
      card.id !== leech.id &&
      !card.suspended &&
      card.refId !== leech.refId &&
      tag !== undefined &&
      card.skillTags.includes(tag),
  );

  // An unseen card first; otherwise the one with the fewest lapses.
  const replacement =
    candidates.find(isNew) ??
    [...candidates].sort((a, b) => a.fsrs.lapses - b.fsrs.lapses)[0] ??
    null;

  return {
    leech,
    leechSentence: byId.get(leech.refId),
    replacement,
    replacementSentence: replacement ? byId.get(replacement.refId) : undefined,
    ...(tag !== undefined ? { tag } : { tag: undefined }),
  };
}

/** Every suspended leech, worst first. */
export async function pendingLeeches(database: SprachwerkDB = db): Promise<ReviewCard[]> {
  const cards = await database.cards.toArray();
  return cards
    .filter((card) => card.leech && card.suspended)
    .sort((a, b) => b.fsrs.lapses - a.fsrs.lapses);
}

/**
 * Retires a leech for good and un-suspends its replacement so it enters the
 * queue. The leech stays in the database with its history — deleting it would
 * lose the evidence that this sentence does not work.
 */
export async function acceptReformulation(
  leechId: string,
  replacementId: string | null,
  database: SprachwerkDB = db,
): Promise<void> {
  await database.transaction('rw', database.cards, async () => {
    const leech = await database.cards.get(leechId);
    if (leech) await database.cards.put({ ...leech, suspended: true, leech: true });
    if (!replacementId) return;
    const replacement = await database.cards.get(replacementId);
    if (replacement) await database.cards.put({ ...replacement, suspended: false });
  });
}

/** Puts a leech back in circulation — the learner's call, not the app's. */
export async function reviveLeech(
  cardId: string,
  database: SprachwerkDB = db,
): Promise<void> {
  const card = await database.cards.get(cardId);
  if (!card) return;
  await database.cards.put({ ...card, suspended: false, leech: false });
}
