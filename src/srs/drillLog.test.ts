import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SprachwerkDB } from '../db/schema';
import {
  cognateEstimate,
  computeEstimate,
  computeFactoryStats,
  computeMastery,
  factoryStats,
  weakRuleIds,
  MASTERY_MIN_ATTEMPTS,
  recordDrillAttempt,
  ruleFromTag,
  ruleMastery,
  ruleTag,
} from './drillLog';
import { buildCognateDrill, ruleNeed } from './cognateQueue';
import type { CognatePair, CognateRuleId, DrillAttempt, FalseFriend } from '../types';

let db: SprachwerkDB;
let counter = 0;

beforeEach(async () => {
  db = new SprachwerkDB(`sprachwerk-drill-${counter++}-${Date.now()}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

function attempt(
  rule: CognateRuleId,
  correct: boolean,
  index = 0,
  itemId = `cog:${rule}:item${index}`,
): Omit<DrillAttempt, 'id'> {
  return {
    ts: 1_700_000_000_000 + index * 1000,
    module: 'cognate',
    drill: 'guess-de',
    itemId,
    skillTags: [ruleTag(rule)],
    correct,
    score: correct ? 1 : 0.2,
    answer: correct ? 'Wasser' : 'Watter',
    expected: 'Wasser',
  };
}

function pair(id: string, rule: CognateRuleId, cefr: CognatePair['cefr']): CognatePair {
  return {
    id,
    english: 'x',
    german: 'X',
    englishMarks: [],
    germanMarks: [],
    rule,
    confidence: 'shifted',
    cefr,
    example: 'x',
  };
}

describe('tag helpers', () => {
  it('round-trips a rule id through its skill tag', () => {
    expect(ruleTag('t-s')).toBe('cognate.t-s');
    expect(ruleFromTag('cognate.t-s')).toBe('t-s');
    expect(ruleFromTag('cognate.false-friend')).toBeUndefined();
    expect(ruleFromTag('order.v2')).toBeUndefined();
  });
});

describe('recordDrillAttempt', () => {
  it('logs the attempt and writes no error event when correct', async () => {
    await recordDrillAttempt(attempt('t-s', true), db);
    expect(await db.drillLog.count()).toBe(1);
    expect(await db.errors.count()).toBe(0);
  });

  it('writes one ErrorEvent per skill tag when wrong', async () => {
    await recordDrillAttempt(
      { ...attempt('t-s', false), skillTags: [ruleTag('t-s'), ruleTag('p-f')] },
      db,
    );
    const errors = await db.errors.toArray();
    expect(errors).toHaveLength(2);
    expect(errors.map((event) => event.skillTag).sort()).toEqual(['cognate.p-f', 'cognate.t-s']);
    // The item id stands in for a card id — these drills have no FSRS card.
    expect(errors[0]?.cardId).toMatch(/^cog:/);
  });

  it('grades the miss by how close it was', async () => {
    await recordDrillAttempt({ ...attempt('t-s', false), score: 0.9 }, db);
    await recordDrillAttempt({ ...attempt('p-f', false, 1), score: 0.1 }, db);
    const kinds = (await db.errors.toArray()).map((event) => event.diffKind);
    expect(kinds).toContain('spelling');
    expect(kinds).toContain('lexical');
  });
});

describe('computeMastery', () => {
  it('reports zero attempts for a rule never drilled', () => {
    const rows = computeMastery([]);
    expect(rows).toHaveLength(12);
    expect(rows.every((row) => row.attempts === 0 && !row.mastered)).toBe(true);
    expect(rows[0]?.attemptsToAssess).toBe(MASTERY_MIN_ATTEMPTS);
  });

  it('will not call a rule mastered on too little evidence', () => {
    // Three from three is 100% accuracy and still not enough to claim mastery.
    const attempts = [0, 1, 2].map((i) => attempt('t-s', true, i)) as DrillAttempt[];
    const row = computeMastery(attempts).find((entry) => entry.rule === 't-s')!;
    expect(row.accuracy).toBe(1);
    expect(row.mastered).toBe(false);
    expect(row.attemptsToAssess).toBe(MASTERY_MIN_ATTEMPTS - 3);
  });

  it('calls a rule mastered once there is enough evidence', () => {
    const attempts = Array.from({ length: 10 }, (_, i) =>
      attempt('t-s', true, i),
    ) as DrillAttempt[];
    const row = computeMastery(attempts).find((entry) => entry.rule === 't-s')!;
    expect(row.mastered).toBe(true);
  });

  it('does not call a rule mastered below the accuracy bar', () => {
    const attempts = Array.from({ length: 10 }, (_, i) =>
      attempt('t-s', i < 6, i),
    ) as DrillAttempt[];
    const row = computeMastery(attempts).find((entry) => entry.rule === 't-s')!;
    expect(row.accuracy).toBeCloseTo(0.6);
    expect(row.mastered).toBe(false);
  });

  it('lets old failures fall out of the window', () => {
    // 10 early failures then 20 successes: the window only sees the successes.
    const early = Array.from({ length: 10 }, (_, i) => attempt('t-s', false, i));
    const late = Array.from({ length: 20 }, (_, i) => attempt('t-s', true, 100 + i));
    const row = computeMastery([...early, ...late] as DrillAttempt[]).find(
      (entry) => entry.rule === 't-s',
    )!;
    expect(row.mastered).toBe(true);
    expect(row.attempts).toBe(20);
  });

  it('credits every rule named on a multi-rule pair', () => {
    const attempts = Array.from({ length: 10 }, (_, i) => ({
      ...attempt('t-s', true, i),
      skillTags: [ruleTag('t-s'), ruleTag('p-f')],
    })) as DrillAttempt[];
    const rows = computeMastery(attempts);
    expect(rows.find((row) => row.rule === 't-s')?.mastered).toBe(true);
    expect(rows.find((row) => row.rule === 'p-f')?.mastered).toBe(true);
  });

  it('reads back through the database', async () => {
    for (let i = 0; i < 10; i++) await recordDrillAttempt(attempt('d-t', true, i), db);
    const rows = await ruleMastery(db);
    expect(rows.find((row) => row.rule === 'd-t')?.mastered).toBe(true);
  });
});

describe('the Cognate Estimator', () => {
  const pairs: CognatePair[] = [
    pair('a1', 't-s', 'B1'),
    pair('a2', 't-s', 'B2'),
    pair('a3', 't-s', 'A1'),
    pair('b1', 'p-f', 'B1'),
    pair('b2', 'p-f', 'B2'),
  ];

  it('claims nothing when no rule is mastered', () => {
    const estimate = computeEstimate(pairs, computeMastery([]), new Set(), 0);
    expect(estimate.decodableUpper).toBe(0);
    expect(estimate.masteredRules).toBe(0);
  });

  it('counts only B1/B2 pairs under mastered rules', () => {
    const attempts = Array.from({ length: 10 }, (_, i) =>
      attempt('t-s', true, i),
    ) as DrillAttempt[];
    const estimate = computeEstimate(pairs, computeMastery(attempts), new Set(), attempts.length);
    expect(estimate.masteredRules).toBe(1);
    // a1 and a2 are B1/B2 under t-s. a3 is A1, b1/b2 are under an unmastered rule.
    expect(estimate.decodableUpper).toBe(2);
    expect(estimate.decodableTotal).toBe(3);
  });

  it('excludes words the learner has already been drilled on', () => {
    // This is what makes the number mean "without study" rather than "in total".
    const attempts = Array.from({ length: 10 }, (_, i) =>
      attempt('t-s', true, i),
    ) as DrillAttempt[];
    const mastery = computeMastery(attempts);
    expect(computeEstimate(pairs, mastery, new Set(), 10).decodableUpper).toBe(2);
    expect(computeEstimate(pairs, mastery, new Set(['a1']), 10).decodableUpper).toBe(1);
    expect(computeEstimate(pairs, mastery, new Set(['a1', 'a2']), 10).decodableUpper).toBe(0);
  });

  it('reports the corpus size as the denominator, unmodified', () => {
    const estimate = computeEstimate(pairs, computeMastery([]), new Set(), 0);
    expect(estimate.corpusTotal).toBe(5);
    expect(estimate.corpusUpper).toBe(4);
  });

  it('never claims more than the corpus contains', () => {
    const attempts = [
      ...Array.from({ length: 10 }, (_, i) => attempt('t-s', true, i)),
      ...Array.from({ length: 10 }, (_, i) => attempt('p-f', true, 50 + i)),
    ] as DrillAttempt[];
    const estimate = computeEstimate(pairs, computeMastery(attempts), new Set(), 20);
    expect(estimate.decodableTotal).toBeLessThanOrEqual(estimate.corpusTotal);
    expect(estimate.decodableUpper).toBeLessThanOrEqual(estimate.corpusUpper);
  });

  it('computes end to end against the database', async () => {
    for (let i = 0; i < 10; i++) await recordDrillAttempt(attempt('t-s', true, i, 'a1'), db);
    const estimate = await cognateEstimate(pairs, db);
    expect(estimate.masteredRules).toBe(1);
    // a1 was the drilled item, so only a2 is left as decodable-without-study.
    expect(estimate.decodableUpper).toBe(1);
    expect(estimate.attempts).toBe(10);
  });
});

describe('Word Factory stats — per rule and per word are different questions', () => {
  function factoryAttempt(
    ruleId: string,
    itemId: string,
    correct: boolean,
    index: number,
  ): DrillAttempt {
    return {
      ts: 1_700_000_000_000 + index * 1000,
      module: 'gender',
      drill: 'gender-reflex',
      itemId,
      ruleId,
      skillTags: ['gender.assignment'],
      correct,
      score: correct ? 1 : 0,
      answer: 'f',
      expected: 'f',
    };
  }

  it('reports a strong rule and a weak word inside it at the same time', () => {
    // Nine right on -ung across different nouns, but Zeitung wrong every time.
    // Averaging these together would hide both facts.
    const attempts = [
      ...Array.from({ length: 9 }, (_, i) =>
        factoryAttempt('suf-ung', `gr:suf-ung:word${i}`, true, i),
      ),
      ...Array.from({ length: 3 }, (_, i) =>
        factoryAttempt('suf-ung', 'gr:suf-ung:Zeitung', false, 50 + i),
      ),
    ];
    const stats = computeFactoryStats(attempts);

    const rule = stats.byRule.find((row) => row.id === 'suf-ung')!;
    expect(rule.attempts).toBe(12);
    expect(rule.accuracy).toBeCloseTo(9 / 12);

    const word = stats.byItem.find((row) => row.id === 'gr:suf-ung:Zeitung')!;
    expect(word.attempts).toBe(3);
    expect(word.accuracy).toBe(0);
  });

  it('ignores attempts with no rule id when tallying rules', () => {
    const stats = computeFactoryStats([
      { ...factoryAttempt('suf-ung', 'a', true, 0), ruleId: undefined },
    ]);
    expect(stats.byRule).toEqual([]);
    expect(stats.byItem).toHaveLength(1);
  });

  it('ranks the weakest rules first and needs evidence before calling one weak', () => {
    const attempts = [
      ...Array.from({ length: 6 }, (_, i) => factoryAttempt('suf-nis', `n${i}`, false, i)),
      ...Array.from({ length: 6 }, (_, i) => factoryAttempt('suf-ung', `u${i}`, true, 20 + i)),
      // Only two attempts: not enough to declare a weakness.
      ...Array.from({ length: 2 }, (_, i) => factoryAttempt('suf-ik', `k${i}`, false, 40 + i)),
    ];
    const weak = weakRuleIds(computeFactoryStats(attempts));
    expect(weak[0]).toBe('suf-nis');
    expect(weak).not.toContain('suf-ung');
    expect(weak).not.toContain('suf-ik');
  });

  it('reads back from the database across all three factory modules', async () => {
    await recordDrillAttempt(
      { ...factoryAttempt('compound-head', 'cg:cmp:handschuh', true, 0), module: 'compound' },
      db,
    );
    await recordDrillAttempt(
      { ...factoryAttempt('ver', 'pm:pv:ver:stehen', false, 1), module: 'prefix' },
      db,
    );
    const stats = await factoryStats(db);
    expect(stats.attempts).toBe(2);
    expect(stats.byRule.map((row) => row.id).sort()).toEqual(['compound-head', 'ver']);
  });

  it('does not mix cognate attempts into the factory stats', async () => {
    await recordDrillAttempt(attempt('t-s', true), db);
    expect((await factoryStats(db)).attempts).toBe(0);
  });
});

describe('drill selection', () => {
  const pairs: CognatePair[] = [
    ...Array.from({ length: 8 }, (_, i) => pair(`t${i}`, 't-s', 'B1')),
    ...Array.from({ length: 8 }, (_, i) => pair(`p${i}`, 'p-f', 'B1')),
    ...Array.from({ length: 8 }, (_, i) => pair(`d${i}`, 'd-t', 'B1')),
  ];
  const friends: FalseFriend[] = Array.from({ length: 5 }, (_, i) => ({
    id: `ff${i}`,
    german: 'Gift',
    looksLike: 'gift',
    actualMeaning: 'poison',
    englishWordIs: 'Geschenk',
    cefr: 'A2',
    example: 'x',
    exampleEnglish: 'x',
    trap: 'x',
  }));

  const base = {
    pairs,
    falseFriends: friends,
    mastery: computeMastery([]),
    seen: new Set<string>(),
    count: 9,
    seed: 42,
  };

  it('returns exactly the requested number of items', () => {
    expect(buildCognateDrill({ ...base, kind: 'guess-de' })).toHaveLength(9);
  });

  it('never repeats an item within one drill', () => {
    const items = buildCognateDrill({ ...base, kind: 'guess-de' });
    const ids = items.map((item) => (item.kind === 'false-friend' ? item.friend.id : item.pair.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('prefers words the learner has never seen', () => {
    // SPEC §3.2: guess-the-German must show a word never seen in German.
    const seen = new Set(pairs.slice(0, 20).map((p) => p.id));
    const items = buildCognateDrill({ ...base, kind: 'guess-de', seen, count: 4 });
    const ids = items.map((item) => (item.kind === 'false-friend' ? '' : item.pair.id));
    expect(ids.every((id) => !seen.has(id))).toBe(true);
  });

  it('falls back to seen words once unseen ones run out', () => {
    const seen = new Set(pairs.map((p) => p.id));
    expect(buildCognateDrill({ ...base, kind: 'guess-de', seen, count: 5 })).toHaveLength(5);
  });

  it('weights a failing rule above a mastered one', () => {
    const attempts = [
      ...Array.from({ length: 10 }, (_, i) => attempt('t-s', true, i)),
      ...Array.from({ length: 10 }, (_, i) => attempt('p-f', false, 50 + i)),
    ] as DrillAttempt[];
    const items = buildCognateDrill({
      ...base,
      kind: 'guess-de',
      mastery: computeMastery(attempts),
      count: 12,
    });
    const byRule = items.reduce<Record<string, number>>((acc, item) => {
      if (item.kind === 'false-friend') return acc;
      acc[item.pair.rule] = (acc[item.pair.rule] ?? 0) + 1;
      return acc;
    }, {});
    expect(byRule['p-f'] ?? 0).toBeGreaterThan(byRule['t-s'] ?? 0);
  });

  it('gives a mastered rule less weight but never zero', () => {
    const mastered = computeMastery(
      Array.from({ length: 10 }, (_, i) => attempt('t-s', true, i)) as DrillAttempt[],
    );
    expect(ruleNeed(mastered.find((row) => row.rule === 't-s')!)).toBeLessThan(
      ruleNeed(mastered.find((row) => row.rule === 'p-f')!),
    );
    expect(ruleNeed(mastered.find((row) => row.rule === 't-s')!)).toBeGreaterThan(0);
  });

  it('restricts to one rule when asked', () => {
    const items = buildCognateDrill({ ...base, kind: 'guess-de', onlyRule: 'd-t', count: 5 });
    expect(items).toHaveLength(5);
    expect(items.every((item) => item.kind !== 'false-friend' && item.pair.rule === 'd-t')).toBe(true);
  });

  it('draws false friends from their own pool', () => {
    const items = buildCognateDrill({ ...base, kind: 'false-friend', count: 3 });
    expect(items).toHaveLength(3);
    expect(items.every((item) => item.kind === 'false-friend')).toBe(true);
  });

  it('is deterministic for a given seed', () => {
    const ids = (seed: number): string =>
      buildCognateDrill({ ...base, kind: 'guess-de', seed })
        .map((item) => (item.kind === 'false-friend' ? item.friend.id : item.pair.id))
        .join(',');
    expect(ids(7)).toBe(ids(7));
  });

  it('copes with an empty corpus', () => {
    expect(
      buildCognateDrill({ ...base, kind: 'guess-de', pairs: [], falseFriends: [] }),
    ).toEqual([]);
  });
});
