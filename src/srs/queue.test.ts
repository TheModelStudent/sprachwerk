import { describe, expect, it } from 'vitest';
import { buildQueue, countQueue, interleave, isInterleaved, mulberry32 } from './queue';
import { createScheduler } from './fsrs';
import type { ReviewCard, SkillTag } from '../types';

const NOW = new Date('2026-07-25T09:00:00Z');
const engine = createScheduler({ retention: 0.9, enableFuzz: false });

function card(id: string, tags: SkillTag[], options: Partial<ReviewCard> = {}): ReviewCard {
  return {
    id,
    kind: 'cloze',
    refId: id.split(':')[0] ?? id,
    skillTags: tags,
    fsrs: engine.newCard(NOW),
    suspended: false,
    leech: false,
    ...options,
  };
}

function dueCard(id: string, tags: SkillTag[], daysOverdue = 1): ReviewCard {
  const base = card(id, tags);
  const { card: reviewed } = engine.apply(base.fsrs, 3, NOW);
  return {
    ...base,
    fsrs: {
      ...reviewed,
      state: 2,
      due: new Date(NOW.getTime() - daysOverdue * 86_400_000),
    },
  };
}

describe('queue — counting', () => {
  it('separates due, new and suspended', () => {
    const cards = [
      card('a', ['order.v2']),
      card('b', ['order.v2']),
      dueCard('c', ['adj.weak']),
      { ...card('d', ['adj.weak']), suspended: true },
    ];
    expect(countQueue(cards, NOW)).toEqual({ due: 1, newAvailable: 2, suspended: 1 });
  });

  it('does not count a card scheduled into the future as due', () => {
    const future = dueCard('a', ['order.v2'], -5);
    expect(countQueue([future], NOW).due).toBe(0);
  });
});

describe('queue — interleaving', () => {
  it('never puts two cards with a shared skill tag back to back', () => {
    const cards = [
      card('a1', ['adj.weak']),
      card('a2', ['adj.weak']),
      card('a3', ['adj.weak']),
      card('b1', ['order.v2']),
      card('b2', ['order.v2']),
      card('b3', ['order.v2']),
    ];
    const ordered = interleave(cards);
    expect(ordered).toHaveLength(6);
    expect(isInterleaved(ordered)).toBe(true);
  });

  it('separates cards that share only one of several tags', () => {
    const cards = [
      card('a', ['case.dat.after-verb', 'gender.assignment']),
      card('b', ['gender.assignment']),
      card('c', ['order.v2']),
    ];
    expect(isInterleaved(interleave(cards))).toBe(true);
  });

  it('still returns every card when perfect interleaving is impossible', () => {
    // A Weak Spot Gauntlet drawn from one failing tag cannot be interleaved.
    const cards = [card('a', ['adj.weak']), card('b', ['adj.weak'])];
    const ordered = interleave(cards);
    expect(ordered.map((c) => c.id).sort()).toEqual(['a', 'b']);
  });

  it('handles an empty queue', () => {
    expect(interleave([])).toEqual([]);
  });
});

describe('queue — building', () => {
  const deck = [
    dueCard('d1', ['adj.weak']),
    dueCard('d2', ['order.v2']),
    dueCard('d3', ['case.gen']),
    card('n1', ['adj.strong']),
    card('n2', ['verb.passive']),
    card('n3', ['nominalization']),
    card('n4', ['particle.modal']),
    { ...card('s1', ['adj.weak']), suspended: true },
  ];

  it('includes every due card and caps new cards at the daily limit', () => {
    const queue = buildQueue(deck, {
      now: NOW,
      dailyNewLimit: 2,
      dailyReviewLimit: 0,
      seed: 1,
    });
    const ids = queue.map((c) => c.id);
    expect(ids).toContain('d1');
    expect(ids).toContain('d2');
    expect(ids).toContain('d3');
    expect(ids.filter((id) => id.startsWith('n'))).toHaveLength(2);
  });

  it('excludes suspended cards entirely', () => {
    const queue = buildQueue(deck, {
      now: NOW,
      dailyNewLimit: 10,
      dailyReviewLimit: 0,
      seed: 1,
    });
    expect(queue.map((c) => c.id)).not.toContain('s1');
  });

  it('subtracts cards already introduced today from the new allowance', () => {
    const queue = buildQueue(deck, {
      now: NOW,
      dailyNewLimit: 3,
      dailyReviewLimit: 0,
      introducedToday: 2,
      seed: 1,
    });
    expect(queue.filter((c) => c.id.startsWith('n'))).toHaveLength(1);
  });

  it('introduces nothing new once the day limit is used up', () => {
    const queue = buildQueue(deck, {
      now: NOW,
      dailyNewLimit: 2,
      dailyReviewLimit: 0,
      introducedToday: 5,
      seed: 1,
    });
    expect(queue.filter((c) => c.id.startsWith('n'))).toHaveLength(0);
  });

  it('honours a review cap, and treats 0 as unlimited', () => {
    const capped = buildQueue(deck, {
      now: NOW,
      dailyNewLimit: 0,
      dailyReviewLimit: 2,
      seed: 1,
    });
    expect(capped).toHaveLength(2);

    const uncapped = buildQueue(deck, {
      now: NOW,
      dailyNewLimit: 0,
      dailyReviewLimit: 0,
      seed: 1,
    });
    expect(uncapped).toHaveLength(3);
  });

  it('interleaves the result', () => {
    const cards = [
      dueCard('a1', ['adj.weak']),
      dueCard('a2', ['adj.weak']),
      dueCard('b1', ['order.v2']),
      dueCard('b2', ['order.v2']),
    ];
    const queue = buildQueue(cards, {
      now: NOW,
      dailyNewLimit: 0,
      dailyReviewLimit: 0,
      seed: 7,
    });
    expect(isInterleaved(queue)).toBe(true);
  });

  it('is stable for a given seed and varies across seeds', () => {
    const options = { now: NOW, dailyNewLimit: 4, dailyReviewLimit: 0 };
    const a = buildQueue(deck, { ...options, seed: 1 }).map((c) => c.id);
    const b = buildQueue(deck, { ...options, seed: 1 }).map((c) => c.id);
    expect(a).toEqual(b);

    const seeds = [1, 2, 3, 4, 5].map((seed) =>
      buildQueue(deck, { ...options, seed }).map((c) => c.id).join(','),
    );
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });
});

describe('queue — prng', () => {
  it('is deterministic and stays inside [0, 1)', () => {
    const a = Array.from({ length: 20 }, mulberry32(42));
    const random = mulberry32(42);
    const b = Array.from({ length: 20 }, random);
    expect(a).toEqual(b);
    for (const value of a) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});
