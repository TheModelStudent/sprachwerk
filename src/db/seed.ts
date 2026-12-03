/**
 * Loads /content into IndexedDB.
 *
 * Runs on every boot and is idempotent. The invariant that matters: seeding
 * NEVER writes to a card that already exists. Card rows carry FSRS state, and
 * silently resetting an interval would be indistinguishable from the scheduler
 * misbehaving.
 */
import { db, getSettings, patchSettings, type SprachwerkDB } from './schema';
import { CONTENT_VERSION, loadSentences } from '../content/load';
import { createScheduler } from '../srs/fsrs';
import type { ReviewCard, Sentence } from '../types';

export function clozeCardId(sentenceId: string, targetIndex: number): string {
  return `${sentenceId}:cloze:${targetIndex}`;
}

/**
 * Marks a sentence the learner mined from the Reader. Lives here rather than in
 * db/lexemes.ts so the dependency runs one way: mining needs the card-id
 * convention, and seeding needs to know what not to orphan.
 */
export const MINED_SOURCE = 'mined' as const;

export function isMined(sentence: Pick<Sentence, 'source'>): boolean {
  return (sentence.source ?? '').startsWith(`${MINED_SOURCE}:`);
}

export function clozeCardsFor(sentence: Sentence, newFsrs: () => ReviewCard['fsrs']): ReviewCard[] {
  return sentence.clozeTargets.map((target, index) => ({
    id: clozeCardId(sentence.id, index),
    kind: 'cloze',
    refId: sentence.id,
    // The TARGET's tags, not the sentence's. See srs/errorLog.ts.
    skillTags: [...target.tests],
    fsrs: newFsrs(),
    suspended: false,
    leech: false,
    targetIndex: index,
  }));
}

/** Word count, for deciding which kinds a sentence can carry. */
function wordCount(sentence: Sentence): number {
  return sentence.de.split(/\s+/).filter(Boolean).length;
}

/**
 * The non-cloze productive cards (SPEC §3.8).
 *
 * These take the SENTENCE's grammarTags rather than a single target's, because
 * they genuinely test the whole sentence — producing it from English exercises
 * every structure in it at once, which is the point of having them alongside
 * cloze rather than instead of it.
 *
 * `build` is limited to short sentences: past about nine tiles the drill stops
 * being about word order and starts being about visual search.
 */
export function productiveCardsFor(
  sentence: Sentence,
  newFsrs: () => ReviewCard['fsrs'],
): ReviewCard[] {
  const base = {
    refId: sentence.id,
    skillTags: [...sentence.grammarTags],
    suspended: false,
    leech: false,
  };
  const cards: ReviewCard[] = [
    { ...base, id: `${sentence.id}:produce`, kind: 'produce', fsrs: newFsrs() },
    { ...base, id: `${sentence.id}:listen-write`, kind: 'listen-write', fsrs: newFsrs() },
    { ...base, id: `${sentence.id}:speak`, kind: 'speak', fsrs: newFsrs() },
  ];

  const words = wordCount(sentence);
  if (words >= 3 && words <= 9) {
    cards.push({ ...base, id: `${sentence.id}:build`, kind: 'build', fsrs: newFsrs() });
  }

  // A sentence with no English has nothing to prompt a `produce` card with.
  return sentence.en.trim().length > 0
    ? cards
    : cards.filter((card) => card.kind !== 'produce');
}

export interface SeedReport {
  sentences: number;
  cardsCreated: number;
  cardsOrphaned: number;
  contentVersion: string;
}

export async function seed(database: SprachwerkDB = db): Promise<SeedReport> {
  const sentences = loadSentences();
  const settings = await getSettings(database);
  const scheduler = createScheduler({
    retention: settings.retention,
    maximumInterval: settings.maximumInterval,
    enableFuzz: settings.enableFuzz,
  });
  const now = new Date();

  const desired = sentences.flatMap((sentence) => [
    ...clozeCardsFor(sentence, () => scheduler.newCard(now)),
    ...productiveCardsFor(sentence, () => scheduler.newCard(now)),
  ]);
  const desiredIds = new Set(desired.map((card) => card.id));

  let cardsCreated = 0;
  let cardsOrphaned = 0;

  await database.transaction('rw', database.sentences, database.cards, async () => {
    // bulkPut, not clear-then-put: mined sentences share this table and are not
    // reproducible from /content.
    await database.sentences.bulkPut(sentences);

    const existingIds = new Set(await database.cards.toCollection().primaryKeys());
    const missing = desired.filter((card) => !existingIds.has(card.id));
    if (missing.length > 0) {
      await database.cards.bulkAdd(missing);
      cardsCreated = missing.length;
    }

    // Mined sentences live only in IndexedDB — they were never in /content and
    // never will be, so they must not be treated as missing content. Without
    // this, every card the learner mined from the Reader would be suspended by
    // the next boot.
    const minedRefs = new Set(
      (await database.sentences.toArray()).filter(isMined).map((sentence) => sentence.id),
    );

    // A card whose sentence or gap disappeared from /content cannot be rendered.
    // Suspend rather than delete: the review history stays intact and the card
    // comes back automatically if the sentence returns.
    const orphans = (await database.cards.toArray()).filter(
      (card) => !desiredIds.has(card.id) && !minedRefs.has(card.refId) && !card.suspended,
    );
    if (orphans.length > 0) {
      await database.cards.bulkPut(orphans.map((card) => ({ ...card, suspended: true })));
      cardsOrphaned = orphans.length;
    }

    // Bring back cards that were orphaned by an earlier edit and now exist again.
    const revivable = (await database.cards.toArray()).filter(
      (card) => desiredIds.has(card.id) && card.suspended && !card.leech,
    );
    if (revivable.length > 0) {
      await database.cards.bulkPut(revivable.map((card) => ({ ...card, suspended: false })));
    }
  });

  if (settings.seededContentVersion !== CONTENT_VERSION) {
    await patchSettings({ seededContentVersion: CONTENT_VERSION }, database);
  }

  return {
    sentences: sentences.length,
    cardsCreated,
    cardsOrphaned,
    contentVersion: CONTENT_VERSION,
  };
}
