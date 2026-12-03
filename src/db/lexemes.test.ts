import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { SprachwerkDB } from './schema';
import { baselineLexemeState, hasBaseline, lexemeStateMap, mineSentence, minedSentences, setLexemeState } from './lexemes';
import { isMined, seed } from './seed';
import type { Cefr } from '../types';

let db: SprachwerkDB;
let counter = 0;

const LEXEMES: { lemma: string; cefr: Cefr }[] = [
  { lemma: 'Haus', cefr: 'A1' },
  { lemma: 'gehen', cefr: 'A1' },
  { lemma: 'Zeitung', cefr: 'A2' },
  { lemma: 'Verfassung', cefr: 'B1' },
  { lemma: 'Strukturwandel', cefr: 'B2' },
];

beforeEach(async () => {
  db = new SprachwerkDB(`lexemes-test-${counter++}`);
  await db.open();
});

describe('baselineLexemeState', () => {
  it('marks everything at or below the chosen level as known', async () => {
    await baselineLexemeState(LEXEMES, 'A2', db);
    const states = await lexemeStateMap(db);
    expect(states.get('Haus')).toBe('known');
    expect(states.get('Zeitung')).toBe('known');
    expect(states.has('Verfassung')).toBe(false);
    expect(states.has('Strukturwandel')).toBe(false);
  });

  it('records the baseline as an assumption, not as evidence', async () => {
    await baselineLexemeState(LEXEMES, 'A1', db);
    const row = await db.lexemeState.get('Haus');
    expect(row?.source).toBe('baseline');
  });

  /**
   * The invariant that matters: a baseline is a guess and a hand-marked word is
   * evidence. Re-baselining must never overwrite what the learner actually said.
   */
  it('never overwrites a hand-marked lemma', async () => {
    await setLexemeState('Strukturwandel', 'known', db);
    await setLexemeState('Haus', 'unknown', db);

    await baselineLexemeState(LEXEMES, 'B2', db);

    const states = await lexemeStateMap(db);
    expect(states.get('Strukturwandel')).toBe('known');
    // Hand-marked as unknown, and the A1 baseline must not undo that.
    expect(states.get('Haus')).toBe('unknown');
    expect((await db.lexemeState.get('Haus'))?.source).toBe('manual');
  });

  it('drops stale baseline rows when the level is lowered', async () => {
    await baselineLexemeState(LEXEMES, 'B2', db);
    expect((await lexemeStateMap(db)).size).toBe(5);

    await baselineLexemeState(LEXEMES, 'A1', db);
    const states = await lexemeStateMap(db);
    expect(states.size).toBe(2);
    expect(states.has('Zeitung')).toBe(false);
  });

  it('reports whether a baseline has been set', async () => {
    expect(await hasBaseline(db)).toBe(false);
    await baselineLexemeState(LEXEMES, 'A1', db);
    expect(await hasBaseline(db)).toBe(true);
  });
});

describe('mineSentence', () => {
  const DE = 'Für neunundvierzig Euro konnte man jeden Bus benutzen.';
  const GAP = 'benutzen';
  const request = {
    de: DE,
    gap: GAP,
    start: DE.indexOf(GAP),
    end: DE.indexOf(GAP) + GAP.length,
    skillTags: ['vocab.mined'] as const,
    origin: 'r01',
  };

  it('creates one sentence and one card', async () => {
    const result = await mineSentence({ ...request, skillTags: [...request.skillTags] }, db);
    expect(await db.sentences.get(result.sentenceId)).toBeDefined();
    const card = await db.cards.get(result.cardId);
    expect(card?.refId).toBe(result.sentenceId);
    expect(card?.suspended).toBe(false);
    expect(card?.targetIndex).toBe(0);
  });

  it('stores offsets that slice back to the gap', async () => {
    const result = await mineSentence({ ...request, skillTags: [...request.skillTags] }, db);
    const sentence = await db.sentences.get(result.sentenceId);
    const target = sentence?.clozeTargets[0];
    expect(sentence?.de.slice(target?.start ?? 0, target?.end ?? 0)).toBe('benutzen');
  });

  it('marks the sentence as mined, with its origin', async () => {
    const result = await mineSentence({ ...request, skillTags: [...request.skillTags] }, db);
    const sentence = await db.sentences.get(result.sentenceId);
    expect(isMined(sentence!)).toBe(true);
    expect(sentence?.source).toBe('mined:r01');
  });

  it('gives distinct ids to two sentences mined in sequence', async () => {
    const first = await mineSentence({ ...request, skillTags: [...request.skillTags] }, db);
    const second = await mineSentence(
      {
        ...request,
        de: 'Ein anderer Satz hier.',
        gap: 'Satz',
        start: 'Ein anderer '.length,
        end: 'Ein anderer Satz'.length,
        skillTags: ['vocab.mined'],
      },
      db,
    );
    expect(first.sentenceId).not.toBe(second.sentenceId);
    expect(await db.sentences.count()).toBe(2);
  });

  it('lists only the mined sentences', async () => {
    await mineSentence({ ...request, skillTags: [...request.skillTags] }, db);
    await seed(db);
    const mined = await minedSentences(db);
    expect(mined).toHaveLength(1);
    expect(await db.sentences.count()).toBeGreaterThan(1);
  });
});

describe('seeding alongside mined content', () => {
  /**
   * The bug this pins: seed() suspends any card whose id is not in /content, and
   * a mined card never is. Without the exemption every card the learner mined
   * from the Reader would be suspended by the next boot — silently, and only
   * noticed weeks later when the sentences never came up for review.
   */
  it('does not suspend a mined card', async () => {
    const result = await mineSentence(
      {
        de: 'Der Zug fährt ab.',
        gap: 'fährt',
        start: 8,
        end: 13,
        skillTags: ['vocab.mined'],
        origin: 'r01',
      },
      db,
    );

    await seed(db);
    await seed(db);

    const card = await db.cards.get(result.cardId);
    expect(card).toBeDefined();
    expect(card?.suspended).toBe(false);
  });

  it('leaves the mined sentence itself in place', async () => {
    const result = await mineSentence(
      {
        de: 'Der Zug fährt ab.',
        gap: 'fährt',
        start: 8,
        end: 13,
        skillTags: ['vocab.mined'],
        origin: 'r01',
      },
      db,
    );
    await seed(db);
    expect(await db.sentences.get(result.sentenceId)).toBeDefined();
  });

  it('still suspends a genuine orphan', async () => {
    await seed(db);
    await db.cards.add({
      id: 'ghost:cloze:0',
      kind: 'cloze',
      refId: 'ghost',
      skillTags: ['gender.assignment'],
      fsrs: (await db.cards.toCollection().first())!.fsrs,
      suspended: false,
      leech: false,
      targetIndex: 0,
    });
    await seed(db);
    expect((await db.cards.get('ghost:cloze:0'))?.suspended).toBe(true);
  });
});
