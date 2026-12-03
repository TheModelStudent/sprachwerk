import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SprachwerkDB } from '../db/schema';
import {
  buildErrorEvents,
  countIntroducedToday,
  measuredRetention,
  recordReview,
  skillStats,
  topWeakSpots,
} from './errorLog';
import { createScheduler } from './fsrs';
import { grade } from '../engine/grader';
import type { ReviewCard, SkillTag } from '../types';

const NOW = new Date('2026-07-25T09:00:00Z');
const engine = createScheduler({ retention: 0.9, enableFuzz: false });

let db: SprachwerkDB;
let dbCount = 0;

beforeEach(async () => {
  db = new SprachwerkDB(`sprachwerk-test-${dbCount++}-${Date.now()}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

function makeCard(id: string, tags: SkillTag[], overrides: Partial<ReviewCard> = {}): ReviewCard {
  return {
    id,
    kind: 'cloze',
    refId: 's001',
    skillTags: tags,
    fsrs: engine.newCard(NOW),
    suspended: false,
    leech: false,
    targetIndex: 0,
    ...overrides,
  };
}

const wrong = (tags: SkillTag[]) =>
  grade({ expected: 'meinem', actual: 'einem', skillTags: tags });
const right = (tags: SkillTag[]) =>
  grade({ expected: 'meinem', actual: 'meinem', skillTags: tags });

describe('buildErrorEvents', () => {
  it('writes nothing when the answer was correct', () => {
    expect(buildErrorEvents(right(['case.dat.after-verb']), 'c1')).toEqual([]);
  });

  it('writes one event per skill tag on the card', () => {
    const events = buildErrorEvents(
      wrong(['case.dat.after-verb', 'gender.assignment']),
      'c1',
      1000,
    );
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.skillTag)).toEqual([
      'case.dat.after-verb',
      'gender.assignment',
    ]);
    expect(events[0]).toMatchObject({
      ts: 1000,
      cardId: 'c1',
      userAnswer: 'einem',
      correct: 'meinem',
      diffKind: 'lexical',
    });
  });

  it('logs near-misses too — they are diagnostic', () => {
    const nearMiss = grade({
      expected: 'Mädchen',
      actual: 'Madchen',
      skillTags: ['gender.assignment'],
    });
    expect(nearMiss.verdict).toBe('near-miss');
    expect(buildErrorEvents(nearMiss, 'c1')).toHaveLength(1);
  });
});

describe('recordReview', () => {
  async function review(
    card: ReviewCard,
    result: ReturnType<typeof grade>,
    rating: 1 | 2 | 3 | 4,
    options: { leechThreshold?: number; now?: Date } = {},
  ): Promise<ReviewCard> {
    const now = options.now ?? NOW;
    const { card: nextFsrs } = engine.apply(card.fsrs, rating, now);
    return recordReview(
      {
        card,
        nextFsrs,
        previousState: card.fsrs.state,
        grade: rating,
        result,
        scheduledDays: nextFsrs.scheduled_days,
        elapsedDays: 0,
        leechThreshold: options.leechThreshold ?? 6,
        now,
      },
      db,
    );
  }

  it('stores the card, the review log row and the error events together', async () => {
    const card = makeCard('c1', ['case.dat.after-verb', 'gender.assignment']);
    await db.cards.put(card);

    const updated = await review(card, wrong(card.skillTags), 1);

    expect(updated.fsrs.due.getTime()).toBeGreaterThan(NOW.getTime());
    expect(await db.cards.get('c1')).toMatchObject({ id: 'c1' });
    expect(await db.reviewLog.count()).toBe(1);
    expect(await db.errors.count()).toBe(2);

    const log = (await db.reviewLog.toArray())[0];
    expect(log).toMatchObject({
      cardId: 'c1',
      rating: 1,
      verdict: 'incorrect',
      diffKind: 'lexical',
      skillTags: ['case.dat.after-verb', 'gender.assignment'],
    });
  });

  it('logs a correct review without writing any error events', async () => {
    const card = makeCard('c1', ['adj.weak']);
    await db.cards.put(card);
    await review(card, right(card.skillTags), 3);

    expect(await db.reviewLog.count()).toBe(1);
    expect(await db.errors.count()).toBe(0);
  });

  it('suspends a card once it passes the leech threshold', async () => {
    const card = makeCard('c1', ['adj.weak'], {
      fsrs: { ...engine.newCard(NOW), lapses: 5, state: 2, reps: 9 },
    });
    await db.cards.put(card);

    const updated = await review(card, wrong(card.skillTags), 1, { leechThreshold: 6 });

    expect(updated.fsrs.lapses).toBe(6);
    expect(updated.leech).toBe(true);
    expect(updated.suspended).toBe(true);
    expect((await db.cards.get('c1'))?.suspended).toBe(true);
  });

  it('leaves a card below the threshold alone', async () => {
    const card = makeCard('c1', ['adj.weak'], {
      fsrs: { ...engine.newCard(NOW), lapses: 2, state: 2, reps: 4 },
    });
    await db.cards.put(card);

    const updated = await review(card, wrong(card.skillTags), 1, { leechThreshold: 6 });
    expect(updated.leech).toBe(false);
    expect(updated.suspended).toBe(false);
  });

  it('records the review even when the card row does not exist yet', async () => {
    const card = makeCard('ghost', ['adj.weak']);
    await review(card, right(card.skillTags), 3);
    expect(await db.cards.get('ghost')).toBeTruthy();
  });
});

describe('skillStats', () => {
  async function seedHistory(): Promise<void> {
    const base = NOW.getTime();
    await db.reviewLog.bulkAdd([
      row('c1', ['adj.weak'], base - 1 * 86_400_000, 1),
      row('c1', ['adj.weak'], base - 2 * 86_400_000, 1),
      row('c1', ['adj.weak'], base - 3 * 86_400_000, 3),
      row('c1', ['adj.weak'], base - 4 * 86_400_000, 3),
      row('c2', ['order.v2'], base - 1 * 86_400_000, 3),
      row('c2', ['order.v2'], base - 40 * 86_400_000, 1),
    ]);
    await db.errors.bulkAdd([
      { ts: base - 1 * 86_400_000, skillTag: 'adj.weak', cardId: 'c1', userAnswer: 'a', correct: 'b', diffKind: 'ending' },
      { ts: base - 2 * 86_400_000, skillTag: 'adj.weak', cardId: 'c1', userAnswer: 'a', correct: 'b', diffKind: 'ending' },
      // Outside the 14-day window.
      { ts: base - 40 * 86_400_000, skillTag: 'order.v2', cardId: 'c2', userAnswer: 'a', correct: 'b', diffKind: 'wordorder' },
    ]);
  }

  function row(
    cardId: string,
    skillTags: SkillTag[],
    ts: number,
    rating: 1 | 2 | 3 | 4,
  ) {
    return {
      ts,
      cardId,
      skillTags,
      rating,
      verdict: (rating === 1 ? 'incorrect' : 'correct') as 'incorrect' | 'correct',
      stateBefore: 2,
      stabilityAfter: 10,
      difficultyAfter: 5,
      elapsedDays: 1,
      scheduledDays: 3,
    };
  }

  it('counts errors and attempts inside the window only', async () => {
    await seedHistory();
    const stats = await skillStats(14, db, NOW);
    const weak = stats.find((stat) => stat.skillTag === 'adj.weak');
    expect(weak).toMatchObject({ errors: 2, attempts: 4 });
    expect(weak?.errorRate).toBeCloseTo(0.5);

    const order = stats.find((stat) => stat.skillTag === 'order.v2');
    expect(order).toMatchObject({ errors: 0, attempts: 1 });
  });

  it('widens the window when asked', async () => {
    await seedHistory();
    const stats = await skillStats(60, db, NOW);
    expect(stats.find((stat) => stat.skillTag === 'order.v2')).toMatchObject({
      errors: 1,
      attempts: 2,
    });
  });

  it('returns nothing for an empty log', async () => {
    expect(await skillStats(14, db, NOW)).toEqual([]);
  });

  it('counts cognate drill attempts, which live in a different table', async () => {
    const base = NOW.getTime();
    await db.drillLog.bulkAdd([
      {
        ts: base - 86_400_000,
        module: 'cognate',
        drill: 'guess-de',
        itemId: 'cog:t-s:water',
        skillTags: ['cognate.t-s'],
        correct: false,
        score: 0.4,
        answer: 'Watter',
        expected: 'Wasser',
      },
      {
        ts: base - 86_400_000,
        module: 'cognate',
        drill: 'guess-de',
        itemId: 'cog:t-s:foot',
        skillTags: ['cognate.t-s'],
        correct: true,
        score: 1,
        answer: 'Fuß',
        expected: 'Fuß',
      },
    ]);
    await db.errors.add({
      ts: base - 86_400_000,
      skillTag: 'cognate.t-s',
      cardId: 'cog:t-s:water',
      userAnswer: 'Watter',
      correct: 'Wasser',
      diffKind: 'spelling',
    });

    const stat = (await skillStats(14, db, NOW)).find((row) => row.skillTag === 'cognate.t-s');
    // Without the drill table this would read 1 error out of 0 attempts.
    expect(stat).toMatchObject({ errors: 1, attempts: 2 });
    expect(stat?.errorRate).toBeCloseTo(0.5);
  });
});

describe('topWeakSpots', () => {
  it('ignores tags with too few attempts to mean anything', async () => {
    const base = NOW.getTime();
    await db.reviewLog.bulkAdd([
      {
        ts: base - 86_400_000,
        cardId: 'c9',
        skillTags: ['verb.passive'],
        rating: 1,
        verdict: 'incorrect',
        stateBefore: 2,
        stabilityAfter: 1,
        difficultyAfter: 5,
        elapsedDays: 1,
        scheduledDays: 1,
      },
    ]);
    await db.errors.add({
      ts: base - 86_400_000,
      skillTag: 'verb.passive',
      cardId: 'c9',
      userAnswer: 'a',
      correct: 'b',
      diffKind: 'lexical',
    });

    expect(await topWeakSpots(3, { minAttempts: 3 }, db, NOW)).toEqual([]);
    expect(await topWeakSpots(3, { minAttempts: 1 }, db, NOW)).toHaveLength(1);
  });
});

describe('countIntroducedToday', () => {
  function introduction(cardId: string, ts: number, stateBefore: number) {
    return {
      ts,
      cardId,
      skillTags: ['adj.weak' as SkillTag],
      rating: 3 as const,
      verdict: 'correct' as const,
      stateBefore,
      stabilityAfter: 1,
      difficultyAfter: 5,
      elapsedDays: 0,
      scheduledDays: 0,
    };
  }

  it('counts each new card once, no matter how many times it was seen', async () => {
    const midday = NOW.getTime();
    await db.reviewLog.bulkAdd([
      introduction('c1', midday - 3_600_000, 0),
      // Same card again in a relearning step — still one introduction.
      introduction('c1', midday - 1_800_000, 1),
      introduction('c2', midday - 1_200_000, 0),
      // A card that was already in review is not an introduction.
      introduction('c3', midday - 600_000, 2),
    ]);
    expect(await countIntroducedToday(db, NOW)).toBe(2);
  });

  it('ignores yesterday', async () => {
    await db.reviewLog.add(introduction('c1', NOW.getTime() - 30 * 3_600_000, 0));
    expect(await countIntroducedToday(db, NOW)).toBe(0);
  });

  it('is 0 on an empty log', async () => {
    expect(await countIntroducedToday(db, NOW)).toBe(0);
  });
});

describe('measuredRetention', () => {
  it('is null with no review-state history', async () => {
    expect(await measuredRetention(30, db, NOW)).toBeNull();
  });

  it('counts anything above Again as retained', async () => {
    const base = NOW.getTime();
    await db.reviewLog.bulkAdd(
      ([3, 3, 3, 1] as const).map((rating, index) => ({
        ts: base - (index + 1) * 3_600_000,
        cardId: `c${index}`,
        skillTags: ['adj.weak' as SkillTag],
        rating,
        verdict: (rating === 1 ? 'incorrect' : 'correct') as 'incorrect' | 'correct',
        stateBefore: 2,
        stabilityAfter: 10,
        difficultyAfter: 5,
        elapsedDays: 1,
        scheduledDays: 3,
      })),
    );
    const measured = await measuredRetention(30, db, NOW);
    expect(measured).toMatchObject({ reviews: 4, retained: 3 });
    expect(measured?.rate).toBeCloseTo(0.75);
  });

  it('ignores learning-step reviews, which are not recall tests', async () => {
    await db.reviewLog.add({
      ts: NOW.getTime() - 3_600_000,
      cardId: 'c1',
      skillTags: ['adj.weak'],
      rating: 3,
      verdict: 'correct',
      stateBefore: 1,
      stabilityAfter: 1,
      difficultyAfter: 5,
      elapsedDays: 0,
      scheduledDays: 0,
    });
    expect(await measuredRetention(30, db, NOW)).toBeNull();
  });
});
