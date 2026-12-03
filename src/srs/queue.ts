/**
 * Daily queue construction and interleaving.
 *
 * SPEC §3.8: "never present two cards with the same skillTag back-to-back."
 * Blocked practice inflates in-session accuracy and destroys transfer, so the
 * interleave is not cosmetic — it is the point.
 */
import type { ReviewCard, SkillTag } from '../types';
import { CARD_STATE } from './fsrs';

export interface QueueOptions {
  now: Date;
  dailyNewLimit: number;
  /** 0 = unlimited. */
  dailyReviewLimit: number;
  /** How many new cards have already been introduced today. */
  introducedToday?: number;
  /** Fixed seed keeps a day's order stable across reloads. */
  seed?: number;
}

export interface QueueCounts {
  due: number;
  newAvailable: number;
  suspended: number;
}

export function isNew(card: ReviewCard): boolean {
  return card.fsrs.state === CARD_STATE.New;
}

export function isDue(card: ReviewCard, now: Date): boolean {
  return !isNew(card) && card.fsrs.due.getTime() <= now.getTime();
}

export function countQueue(cards: readonly ReviewCard[], now: Date): QueueCounts {
  let due = 0;
  let newAvailable = 0;
  let suspended = 0;
  for (const card of cards) {
    if (card.suspended) {
      suspended++;
      continue;
    }
    if (isNew(card)) newAvailable++;
    else if (isDue(card, now)) due++;
  }
  return { due, newAvailable, suspended };
}

export function buildQueue(
  cards: readonly ReviewCard[],
  options: QueueOptions,
): ReviewCard[] {
  const { now, dailyNewLimit, dailyReviewLimit, introducedToday = 0 } = options;
  const random = mulberry32(options.seed ?? daySeed(now));

  const active = cards.filter((card) => !card.suspended);
  const due = shuffle(active.filter((card) => isDue(card, now)), random);
  const fresh = shuffle(active.filter(isNew), random);

  const reviewSlice = dailyReviewLimit > 0 ? due.slice(0, dailyReviewLimit) : due;
  const newAllowance = Math.max(0, dailyNewLimit - introducedToday);
  const newSlice = fresh.slice(0, newAllowance);

  // Due cards first in the raw pool: they are the ones with a decaying memory
  // trace. The interleave below still mixes new cards in so a long review block
  // does not become monotonous.
  return interleave([...reviewSlice, ...newSlice]);
}

/**
 * A card's PRIMARY tag: the thing the card is mainly testing. Cloze cards carry
 * their target's tags, and the first is the one the gap was authored for.
 */
export function primaryTag(card: ReviewCard): SkillTag | undefined {
  return card.skillTags[0];
}

/**
 * Whether a no-two-adjacent arrangement exists at all.
 *
 * It does exactly when the most common tag appears no more than ceil(n/2) times
 * — the standard rearrangement bound. Worth exposing rather than hiding, because
 * a Weak Spot Gauntlet drawn from a single tag genuinely cannot be interleaved,
 * and the honest answer there is "not possible", not a silently broken sequence.
 */
export function canInterleave(cards: readonly ReviewCard[]): boolean {
  if (cards.length <= 1) return true;
  const counts = new Map<string, number>();
  for (const card of cards) {
    const tag = primaryTag(card) ?? '';
    counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  const most = Math.max(...counts.values());
  return most <= Math.ceil(cards.length / 2);
}

/**
 * Interleaves so that no two consecutive cards share a primary skill tag.
 *
 * The obvious greedy — "take the first card that does not collide" — is not
 * enough: it can paint itself into a corner and end up placing two of the same
 * tag together even when a valid arrangement existed. Choosing the tag with the
 * MOST cards remaining is the standard fix and is provably optimal, so this
 * succeeds whenever `canInterleave` is true.
 *
 * Secondary tags are used as a tiebreak only. Guaranteeing on every tag at once
 * is often impossible, and failing softly on a secondary tag is much cheaper
 * than failing on the one the card is actually testing.
 */
export function interleave(cards: readonly ReviewCard[]): ReviewCard[] {
  if (cards.length <= 1) return [...cards];

  const groups = new Map<string, ReviewCard[]>();
  for (const card of cards) {
    const tag = primaryTag(card) ?? '';
    const group = groups.get(tag);
    if (group) group.push(card);
    else groups.set(tag, [card]);
  }

  const out: ReviewCard[] = [];
  let previousTag: string | null = null;
  let previousSecondary = new Set<SkillTag>();

  while (out.length < cards.length) {
    // Every group except the one just used, largest first.
    const candidates = [...groups.entries()]
      .filter(([tag, group]) => group.length > 0 && tag !== previousTag)
      .sort((a, b) => b[1].length - a[1].length);

    // Only the just-used tag is left: no legal move remains, so take from it.
    // canInterleave() tells the caller in advance when this can happen.
    const pool =
      candidates.length > 0
        ? candidates
        : [...groups.entries()].filter(([, group]) => group.length > 0);
    const biggest = pool[0];
    if (!biggest) break;

    // Among the equally-largest groups, prefer one whose card also avoids a
    // secondary-tag repeat.
    const best =
      pool.find(
        ([, group]) =>
          group.length === biggest[1].length &&
          group.some((card) => !card.skillTags.some((tag) => previousSecondary.has(tag))),
      ) ?? biggest;

    const [tag, group] = best;
    const index = group.findIndex(
      (card) => !card.skillTags.some((entry) => previousSecondary.has(entry)),
    );
    const [card] = group.splice(index >= 0 ? index : 0, 1);
    if (!card) break;

    out.push(card);
    previousTag = tag;
    previousSecondary = new Set(card.skillTags);
  }

  return out;
}

/** True when no two adjacent cards share a PRIMARY tag. Used by the tests. */
export function isInterleaved(cards: readonly ReviewCard[]): boolean {
  for (let i = 1; i < cards.length; i++) {
    const previous = cards[i - 1];
    const current = cards[i];
    if (!previous || !current) continue;
    const a = primaryTag(previous);
    const b = primaryTag(current);
    if (a !== undefined && a === b) return false;
  }
  return true;
}

/** Stricter: no two adjacent cards share ANY tag. Not always achievable. */
export function isFullyInterleaved(cards: readonly ReviewCard[]): boolean {
  for (let i = 1; i < cards.length; i++) {
    const previous = cards[i - 1];
    const current = cards[i];
    if (!previous || !current) continue;
    if (current.skillTags.some((tag) => previous.skillTags.includes(tag))) return false;
  }
  return true;
}

// --- deterministic shuffling -------------------------------------------------

export function daySeed(now: Date): number {
  return now.getFullYear() * 10_000 + (now.getMonth() + 1) * 100 + now.getDate();
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = out[i];
    const b = out[j];
    if (a === undefined || b === undefined) continue;
    out[i] = b;
    out[j] = a;
  }
  return out;
}
