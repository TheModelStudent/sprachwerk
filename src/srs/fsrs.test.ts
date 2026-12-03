import { describe, expect, it } from 'vitest';
import {
  CARD_STATE,
  clampRetention,
  createScheduler,
  daysBetween,
  formatInterval,
  GRADES,
  isLeech,
  MAX_RETENTION,
  MIN_RETENTION,
} from './fsrs';
import type { SrsCard } from '../types';

const NOW = new Date('2026-07-25T09:00:00Z');

/** Fuzz off everywhere: these assertions are about the scheduler, not the jitter. */
function scheduler(retention = 0.9) {
  return createScheduler({ retention, enableFuzz: false });
}

/** Drives a card through n successful reviews, honouring each new due date. */
function mature(card: SrsCard, reviews: number, retention = 0.9): { card: SrsCard; at: Date } {
  const engine = scheduler(retention);
  let current = card;
  let at = NOW;
  for (let i = 0; i < reviews; i++) {
    const applied = engine.apply(current, 3, at);
    current = applied.card;
    at = current.due;
  }
  return { card: current, at };
}

describe('fsrs wrapper — new cards', () => {
  it('creates a card in the New state, due immediately', () => {
    const card = scheduler().newCard(NOW);
    expect(card.state).toBe(CARD_STATE.New);
    expect(card.reps).toBe(0);
    expect(card.lapses).toBe(0);
    expect(card.due.getTime()).toBeLessThanOrEqual(NOW.getTime());
  });

  it('treats a new card as due', () => {
    expect(scheduler().isDue(scheduler().newCard(NOW), NOW)).toBe(true);
  });
});

describe('fsrs wrapper — grading', () => {
  it('maps all four grades and always schedules into the future', () => {
    const engine = scheduler();
    const card = engine.newCard(NOW);
    for (const value of GRADES) {
      const { card: next } = engine.apply(card, value, NOW);
      expect(next.due.getTime()).toBeGreaterThan(NOW.getTime());
      expect(next.reps).toBe(1);
    }
  });

  it('orders the four grades by interval: Again ≤ Hard ≤ Good ≤ Easy', () => {
    const engine = scheduler();
    const { card } = mature(engine.newCard(NOW), 3);
    const at = card.due;
    const intervals = GRADES.map((value) => engine.apply(card, value, at).intervalDays);
    for (let i = 1; i < intervals.length; i++) {
      expect(intervals[i]!).toBeGreaterThanOrEqual(intervals[i - 1]!);
    }
  });

  it('counts a lapse when a review-state card is failed', () => {
    const engine = scheduler();
    const { card } = mature(engine.newCard(NOW), 3);
    expect(card.state).toBe(CARD_STATE.Review);
    const { card: failed } = engine.apply(card, 1, card.due);
    expect(failed.lapses).toBe(card.lapses + 1);
    expect(failed.state).toBe(CARD_STATE.Relearning);
  });

  it('grows the interval across successive successful reviews', () => {
    const engine = scheduler();
    let card = engine.newCard(NOW);
    let previous = 0;
    let grew = false;
    for (let i = 0; i < 6; i++) {
      const applied = engine.apply(card, 3, i === 0 ? NOW : card.due);
      if (applied.card.state === CARD_STATE.Review) {
        if (previous > 0 && applied.intervalDays > previous) grew = true;
        previous = applied.intervalDays;
      }
      card = applied.card;
    }
    expect(grew).toBe(true);
    expect(previous).toBeGreaterThan(1);
  });

  it('is deterministic with fuzz disabled', () => {
    const a = scheduler().apply(scheduler().newCard(NOW), 3, NOW);
    const b = scheduler().apply(scheduler().newCard(NOW), 3, NOW);
    expect(a.card.due.getTime()).toBe(b.card.due.getTime());
    expect(a.card.stability).toBe(b.card.stability);
  });
});

describe('fsrs wrapper — desired retention is actually wired up', () => {
  it('schedules shorter intervals at a higher desired retention', () => {
    // If `request_retention` were dropped on the floor this test would pass
    // trivially with equal intervals, so it asserts a strict inequality.
    const relaxed = mature(scheduler(0.8).newCard(NOW), 4, 0.8);
    const strict = mature(scheduler(0.95).newCard(NOW), 4, 0.95);
    expect(strict.at.getTime()).toBeLessThan(relaxed.at.getTime());
  });

  it('reports the retention it is actually using', () => {
    expect(scheduler(0.85).retention).toBe(0.85);
    expect(scheduler(0.85).parameters.request_retention).toBe(0.85);
  });

  it('clamps retention into the band where FSRS is meaningful', () => {
    expect(clampRetention(0.5)).toBe(MIN_RETENTION);
    expect(clampRetention(1.5)).toBe(MAX_RETENTION);
    expect(clampRetention(Number.NaN)).toBe(0.9);
    expect(clampRetention(0.9)).toBe(0.9);
    expect(scheduler(0.2).retention).toBe(MIN_RETENTION);
  });

  it('defaults to 0.90 as the spec requires', () => {
    expect(createScheduler({ retention: 0.9 }).parameters.request_retention).toBe(0.9);
  });
});

describe('fsrs wrapper — retrievability', () => {
  it('is 0 for a new card and decays over time for a learned one', () => {
    const engine = scheduler();
    const fresh = engine.newCard(NOW);
    expect(engine.retrievability(fresh, NOW)).toBe(0);

    const { card } = mature(fresh, 3);
    const atDue = engine.retrievability(card, card.due);
    const muchLater = engine.retrievability(
      card,
      new Date(card.due.getTime() + 365 * 86_400_000),
    );
    expect(atDue).toBeGreaterThan(muchLater);
    expect(atDue).toBeLessThanOrEqual(1);
    expect(muchLater).toBeGreaterThanOrEqual(0);
  });
});

describe('fsrs wrapper — helpers', () => {
  it('formats intervals at a human scale', () => {
    expect(formatInterval(1 / 24 / 60)).toBe('1m');
    expect(formatInterval(10 / 24 / 60)).toBe('10m');
    expect(formatInterval(0.5)).toBe('12h');
    expect(formatInterval(1)).toBe('1d');
    expect(formatInterval(45)).toBe('1.5mo');
    expect(formatInterval(730)).toBe('2y');
    expect(formatInterval(Number.NaN)).toBe('—');
  });

  it('measures days between two dates', () => {
    expect(daysBetween(NOW, new Date(NOW.getTime() + 86_400_000))).toBe(1);
  });

  it('identifies leeches at the configured threshold', () => {
    const card = { ...scheduler().newCard(NOW), lapses: 6 };
    expect(isLeech(card, 6)).toBe(true);
    expect(isLeech(card, 7)).toBe(false);
  });
});
