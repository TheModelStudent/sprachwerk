import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SprachwerkDB } from './schema';
import { clozeCardId, clozeCardsFor, seed } from './seed';
import { createScheduler } from '../srs/fsrs';
import type { ReviewCard, Sentence } from '../types';

const NOW = new Date('2026-07-25T09:00:00Z');
const engine = createScheduler({ retention: 0.9, enableFuzz: false });

let db: SprachwerkDB;
let counter = 0;

beforeEach(async () => {
  db = new SprachwerkDB(`sprachwerk-seed-${counter++}-${Date.now()}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

const SENTENCE: Sentence = {
  id: 's900',
  de: 'Ich helfe meinem Bruder.',
  en: 'I help my brother.',
  cefr: 'A2',
  lexemeIds: [],
  grammarTags: ['case.dat.after-verb', 'order.v2', 'gender.assignment'],
  clozeTargets: [
    { start: 10, end: 16, text: 'meinem', tests: ['case.dat.after-verb'], why: 'helfen takes the dative' },
  ],
};

describe('clozeCardsFor', () => {
  it('makes one card per cloze target, with a stable id', () => {
    const cards = clozeCardsFor(SENTENCE, () => engine.newCard(NOW));
    expect(cards).toHaveLength(1);
    expect(cards[0]?.id).toBe(clozeCardId('s900', 0));
    expect(cards[0]?.refId).toBe('s900');
    expect(cards[0]?.targetIndex).toBe(0);
    expect(cards[0]?.kind).toBe('cloze');
  });

  it("takes the TARGET's tags, not the sentence's", () => {
    // The whole precision of the error log rests on this: the sentence also
    // exercises order.v2 and gender.assignment, but this gap does not test them.
    const cards = clozeCardsFor(SENTENCE, () => engine.newCard(NOW));
    expect(cards[0]?.skillTags).toEqual(['case.dat.after-verb']);
  });
});

describe('seed', () => {
  it('loads the shipped content and creates a card per cloze target', async () => {
    const report = await seed(db);
    expect(report.sentences).toBeGreaterThanOrEqual(60);
    expect(report.cardsCreated).toBeGreaterThan(report.sentences);
    expect(await db.sentences.count()).toBe(report.sentences);
    expect(await db.cards.count()).toBe(report.cardsCreated);
  });

  it('is idempotent — a second run creates nothing', async () => {
    const first = await seed(db);
    const second = await seed(db);
    expect(second.cardsCreated).toBe(0);
    expect(await db.cards.count()).toBe(first.cardsCreated);
  });

  it('never overwrites an existing card, because that would reset its schedule', async () => {
    await seed(db);
    const card = (await db.cards.toArray())[0]!;

    const { card: matured } = engine.apply(card.fsrs, 4, NOW);
    const studied: ReviewCard = { ...card, fsrs: { ...matured, reps: 9, lapses: 2 } };
    await db.cards.put(studied);

    await seed(db);

    const after = await db.cards.get(card.id);
    expect(after?.fsrs.reps).toBe(9);
    expect(after?.fsrs.lapses).toBe(2);
    expect(after?.fsrs.due.getTime()).toBe(studied.fsrs.due.getTime());
  });

  it('records the content version it seeded', async () => {
    const report = await seed(db);
    expect((await db.settings.get('app'))?.seededContentVersion).toBe(report.contentVersion);
  });

  it('suspends a card whose content disappeared instead of deleting it', async () => {
    await seed(db);
    const orphan: ReviewCard = {
      id: 'sGONE:cloze:0',
      kind: 'cloze',
      refId: 'sGONE',
      skillTags: ['adj.weak'],
      fsrs: engine.newCard(NOW),
      suspended: false,
      leech: false,
      targetIndex: 0,
    };
    await db.cards.put(orphan);

    const report = await seed(db);

    expect(report.cardsOrphaned).toBe(1);
    const after = await db.cards.get(orphan.id);
    // Suspended, not deleted: the review history survives an edit to /content.
    expect(after).toBeTruthy();
    expect(after?.suspended).toBe(true);
  });

  it('brings a card back off suspension when its content returns', async () => {
    await seed(db);
    const card = (await db.cards.toArray())[0]!;
    await db.cards.put({ ...card, suspended: true });

    await seed(db);
    expect((await db.cards.get(card.id))?.suspended).toBe(false);
  });

  it('leaves a suspended leech suspended', async () => {
    await seed(db);
    const card = (await db.cards.toArray())[0]!;
    await db.cards.put({ ...card, suspended: true, leech: true });

    await seed(db);
    expect((await db.cards.get(card.id))?.suspended).toBe(true);
  });
});
