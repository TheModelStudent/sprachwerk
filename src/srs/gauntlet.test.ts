import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { SprachwerkDB } from '../db/schema';
import { buildGauntlet, findReformulation, pendingLeeches, acceptReformulation, reviveLeech } from './gauntlet';
import { canInterleave, interleave, isInterleaved, primaryTag } from './queue';
import { createScheduler } from './fsrs';
import type { ReviewCard, SkillTag } from '../types';

const engine = createScheduler({ retention: 0.9, enableFuzz: false });
const NOW = new Date('2026-07-26T09:00:00Z');

let db: SprachwerkDB;
let counter = 0;

function card(id: string, tags: SkillTag[], overrides: Partial<ReviewCard> = {}): ReviewCard {
  return {
    id,
    kind: 'cloze',
    refId: id.split(':')[0] ?? id,
    skillTags: tags,
    fsrs: engine.newCard(NOW),
    suspended: false,
    leech: false,
    targetIndex: 0,
    ...overrides,
  };
}

beforeEach(async () => {
  db = new SprachwerkDB(`gauntlet-${counter++}`);
  await db.open();
});

// ---------------------------------------------------------------------------
// Interleaving (SPEC §3.8)
// ---------------------------------------------------------------------------

describe('interleaving — never two of the same skill in a row', () => {
  it('separates a simple alternating set', () => {
    const cards = [
      card('a1', ['case.gen']),
      card('a2', ['case.gen']),
      card('b1', ['adj.weak']),
      card('b2', ['adj.weak']),
    ];
    expect(isInterleaved(interleave(cards))).toBe(true);
  });

  /**
   * The case the old greedy got wrong: taking the first non-colliding card
   * exhausts the small groups early and strands the big one at the end.
   */
  it('handles a dominant tag that only just fits', () => {
    const cards = [
      ...Array.from({ length: 5 }, (_, i) => card(`big${i}`, ['case.dat.after-verb'])),
      ...Array.from({ length: 3 }, (_, i) => card(`m${i}`, ['adj.weak'])),
      ...Array.from({ length: 2 }, (_, i) => card(`s${i}`, ['order.v2'])),
    ];
    expect(canInterleave(cards)).toBe(true);
    const result = interleave(cards);
    expect(result).toHaveLength(10);
    expect(isInterleaved(result)).toBe(true);
  });

  it('succeeds on every shuffle of a hard-but-possible set', () => {
    const base = [
      ...Array.from({ length: 4 }, (_, i) => card(`x${i}`, ['case.gen'])),
      ...Array.from({ length: 3 }, (_, i) => card(`y${i}`, ['adj.strong'])),
      card('z0', ['order.v2']),
    ];
    for (let trial = 0; trial < 40; trial++) {
      const shuffled = [...base].sort(() => Math.random() - 0.5);
      const result = interleave(shuffled);
      expect(result, `trial ${trial}`).toHaveLength(base.length);
      expect(isInterleaved(result), `trial ${trial}`).toBe(true);
    }
  });

  it('keeps every card exactly once', () => {
    const cards = Array.from({ length: 12 }, (_, i) =>
      card(`c${i}`, [(['case.gen', 'adj.weak', 'order.v2'] as SkillTag[])[i % 3]!]),
    );
    const result = interleave(cards);
    expect(new Set(result.map((entry) => entry.id)).size).toBe(12);
  });

  it('is honest when no arrangement exists', () => {
    // Four of one tag and one of another cannot avoid a repeat.
    const cards = [
      ...Array.from({ length: 4 }, (_, i) => card(`a${i}`, ['case.gen'])),
      card('b0', ['adj.weak']),
    ];
    expect(canInterleave(cards)).toBe(false);
    // It still returns every card rather than dropping any.
    expect(interleave(cards)).toHaveLength(5);
  });

  it('handles empty and single-card inputs', () => {
    expect(interleave([])).toEqual([]);
    expect(interleave([card('a', ['case.gen'])])).toHaveLength(1);
    expect(isInterleaved([card('a', ['case.gen'])])).toBe(true);
  });

  it('reads the primary tag as the first one', () => {
    expect(primaryTag(card('a', ['adj.weak', 'case.gen']))).toBe('adj.weak');
  });
});

// ---------------------------------------------------------------------------
// The Weak Spot Gauntlet
// ---------------------------------------------------------------------------

async function seedErrors(tag: SkillTag, count: number, ts: number): Promise<void> {
  await db.errors.bulkAdd(
    Array.from({ length: count }, () => ({
      ts,
      skillTag: tag,
      cardId: 'x',
      userAnswer: 'falsch',
      correct: 'richtig',
      diffKind: 'ending' as const,
    })),
  );
  await db.reviewLog.bulkAdd(
    Array.from({ length: count + 2 }, () => ({
      ts,
      cardId: 'x',
      skillTags: [tag],
      rating: 1 as const,
      verdict: 'incorrect' as const,
      stateBefore: 2,
      stabilityAfter: 1,
      difficultyAfter: 5,
      elapsedDays: 1,
      scheduledDays: 1,
    })),
  );
}

describe('buildGauntlet', () => {
  it('returns nothing when there are no measured weaknesses', async () => {
    const gauntlet = await buildGauntlet({}, db, NOW);
    expect(gauntlet.cards).toEqual([]);
    expect(gauntlet.tags).toEqual([]);
  });

  it('draws only from the top failing tags', async () => {
    const recent = NOW.getTime() - 2 * 86_400_000;
    await seedErrors('case.gen', 8, recent);
    await seedErrors('adj.weak', 6, recent);
    await seedErrors('order.v2', 4, recent);
    await seedErrors('plural.formation', 1, recent);

    await db.cards.bulkAdd([
      ...Array.from({ length: 8 }, (_, i) => card(`g${i}:cloze:0`, ['case.gen'])),
      ...Array.from({ length: 8 }, (_, i) => card(`a${i}:cloze:0`, ['adj.weak'])),
      ...Array.from({ length: 8 }, (_, i) => card(`o${i}:cloze:0`, ['order.v2'])),
      ...Array.from({ length: 8 }, (_, i) => card(`p${i}:cloze:0`, ['plural.formation'])),
    ]);

    const gauntlet = await buildGauntlet({}, db, NOW);
    expect(gauntlet.tags).toHaveLength(3);
    const chosen = new Set(gauntlet.tags.map((stat) => stat.skillTag));
    expect(chosen.has('plural.formation')).toBe(false);
    for (const entry of gauntlet.cards) {
      expect(entry.skillTags.some((tag) => chosen.has(tag)), entry.id).toBe(true);
    }
  });

  it('builds fifteen cards and interleaves them', async () => {
    const recent = NOW.getTime() - 86_400_000;
    await seedErrors('case.gen', 8, recent);
    await seedErrors('adj.weak', 6, recent);
    await seedErrors('order.v2', 5, recent);
    await db.cards.bulkAdd([
      ...Array.from({ length: 10 }, (_, i) => card(`g${i}:cloze:0`, ['case.gen'])),
      ...Array.from({ length: 10 }, (_, i) => card(`a${i}:cloze:0`, ['adj.weak'])),
      ...Array.from({ length: 10 }, (_, i) => card(`o${i}:cloze:0`, ['order.v2'])),
    ]);

    const gauntlet = await buildGauntlet({}, db, NOW);
    expect(gauntlet.cards).toHaveLength(15);
    expect(isInterleaved(gauntlet.cards)).toBe(true);
    expect(gauntlet.unavoidableRepeats).toBe(false);
  });

  /**
   * Round-robin rather than worst-tag-first. Filling fifteen slots from one tag
   * would be blocked practice, which is the thing interleaving exists to avoid.
   */
  it('spreads across the tags instead of exhausting the worst one', async () => {
    const recent = NOW.getTime() - 86_400_000;
    await seedErrors('case.gen', 9, recent);
    await seedErrors('adj.weak', 5, recent);
    await seedErrors('order.v2', 4, recent);
    await db.cards.bulkAdd([
      ...Array.from({ length: 20 }, (_, i) => card(`g${i}:cloze:0`, ['case.gen'])),
      ...Array.from({ length: 20 }, (_, i) => card(`a${i}:cloze:0`, ['adj.weak'])),
      ...Array.from({ length: 20 }, (_, i) => card(`o${i}:cloze:0`, ['order.v2'])),
    ]);

    const gauntlet = await buildGauntlet({}, db, NOW);
    const counts = new Map<string, number>();
    for (const entry of gauntlet.cards) {
      const tag = entry.skillTags[0] ?? '';
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    // Fifteen slots over three tags: five each, not nine-and-the-rest.
    for (const count of counts.values()) expect(count).toBeLessThanOrEqual(6);
    expect(counts.size).toBe(3);
  });

  it('never includes a suspended card', async () => {
    const recent = NOW.getTime() - 86_400_000;
    await seedErrors('case.gen', 8, recent);
    await db.cards.bulkAdd([
      card('live:cloze:0', ['case.gen']),
      card('dead:cloze:0', ['case.gen'], { suspended: true, leech: true }),
    ]);
    const gauntlet = await buildGauntlet({}, db, NOW);
    expect(gauntlet.cards.map((entry) => entry.id)).not.toContain('dead:cloze:0');
  });

  it('ignores errors outside the window', async () => {
    await seedErrors('case.gen', 9, NOW.getTime() - 40 * 86_400_000);
    await db.cards.bulkAdd([card('g0:cloze:0', ['case.gen'])]);
    const gauntlet = await buildGauntlet({ days: 14 }, db, NOW);
    expect(gauntlet.tags).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Leech reformulation
// ---------------------------------------------------------------------------

describe('leech reformulation', () => {
  beforeEach(async () => {
    await db.sentences.bulkAdd([
      { id: 's001', de: 'Der alte Satz.', en: 'The old sentence.', cefr: 'A2', lexemeIds: [], clozeTargets: [{ start: 0, end: 3, text: 'Der', tests: ['case.gen'] }], grammarTags: ['case.gen'] },
      { id: 's002', de: 'Ein anderer Satz.', en: 'Another sentence.', cefr: 'A2', lexemeIds: [], clozeTargets: [{ start: 0, end: 3, text: 'Ein', tests: ['case.gen'] }], grammarTags: ['case.gen'] },
      { id: 's003', de: 'Ein dritter Satz.', en: 'A third sentence.', cefr: 'A2', lexemeIds: [], clozeTargets: [{ start: 0, end: 3, text: 'Ein', tests: ['adj.weak'] }], grammarTags: ['adj.weak'] },
    ]);
  });

  it('offers a different sentence testing the same skill', async () => {
    const leech = card('s001:cloze:0', ['case.gen'], { suspended: true, leech: true });
    await db.cards.bulkAdd([leech, card('s002:cloze:0', ['case.gen']), card('s003:cloze:0', ['adj.weak'])]);

    const offer = await findReformulation(leech, db);
    expect(offer.replacement?.id).toBe('s002:cloze:0');
    expect(offer.replacementSentence?.de).toBe('Ein anderer Satz.');
    expect(offer.tag).toBe('case.gen');
  });

  /** Reformulating within the same sentence keeps whatever broke it. */
  it('never offers another card from the same sentence', async () => {
    const leech = card('s001:cloze:0', ['case.gen'], { suspended: true, leech: true });
    const sibling = { ...card('s001:cloze:1', ['case.gen']), refId: 's001' };
    await db.cards.bulkAdd([leech, sibling]);

    const offer = await findReformulation(leech, db);
    expect(offer.replacement).toBeNull();
  });

  it('returns null when nothing else tests that skill', async () => {
    const leech = card('s001:cloze:0', ['case.gen'], { suspended: true, leech: true });
    await db.cards.bulkAdd([leech, card('s003:cloze:0', ['adj.weak'])]);
    expect((await findReformulation(leech, db)).replacement).toBeNull();
  });

  it('lists pending leeches worst first', async () => {
    const a = card('s001:cloze:0', ['case.gen'], { suspended: true, leech: true });
    a.fsrs = { ...a.fsrs, lapses: 6 };
    const b = card('s002:cloze:0', ['case.gen'], { suspended: true, leech: true });
    b.fsrs = { ...b.fsrs, lapses: 9 };
    await db.cards.bulkAdd([a, b, card('s003:cloze:0', ['adj.weak'])]);

    const leeches = await pendingLeeches(db);
    expect(leeches.map((entry) => entry.id)).toEqual(['s002:cloze:0', 's001:cloze:0']);
  });

  it('un-suspends the replacement and keeps the leech retired', async () => {
    const leech = card('s001:cloze:0', ['case.gen'], { suspended: true, leech: true });
    const replacement = card('s002:cloze:0', ['case.gen'], { suspended: true });
    await db.cards.bulkAdd([leech, replacement]);

    await acceptReformulation(leech.id, replacement.id, db);
    expect((await db.cards.get(replacement.id))?.suspended).toBe(false);
    expect((await db.cards.get(leech.id))?.suspended).toBe(true);
    // The history survives — the leech is retired, not deleted.
    expect(await db.cards.get(leech.id)).toBeDefined();
  });

  it('can put a leech back if the learner insists', async () => {
    const leech = card('s001:cloze:0', ['case.gen'], { suspended: true, leech: true });
    await db.cards.add(leech);
    await reviveLeech(leech.id, db);
    const revived = await db.cards.get(leech.id);
    expect(revived?.suspended).toBe(false);
    expect(revived?.leech).toBe(false);
  });
});
