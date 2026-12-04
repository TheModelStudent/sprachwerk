import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SprachwerkDB } from './schema';
import { exportProgress, importProgress, suggestedFilename } from './transfer';
import { SCHEMA_VERSION } from './migrations';
import { createScheduler } from '../srs/fsrs';
import { DEFAULT_SETTINGS, type ReviewCard, type Settings } from '../types';

const NOW = new Date('2026-07-25T09:00:00Z');
const engine = createScheduler({ retention: 0.9, enableFuzz: false });

let db: SprachwerkDB;
let counter = 0;

beforeEach(async () => {
  db = new SprachwerkDB(`sprachwerk-transfer-${counter++}-${Date.now()}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

function reviewedCard(id: string): ReviewCard {
  const { card } = engine.apply(engine.newCard(NOW), 3, NOW);
  return {
    id,
    kind: 'cloze',
    refId: 's001',
    skillTags: ['case.dat.after-verb'],
    fsrs: card,
    suspended: false,
    leech: false,
    targetIndex: 0,
  };
}

async function seedProgress(): Promise<void> {
  await db.cards.bulkPut([reviewedCard('c1'), reviewedCard('c2')]);
  await db.errors.add({
    ts: NOW.getTime(),
    skillTag: 'case.dat.after-verb',
    cardId: 'c1',
    userAnswer: 'meinen',
    correct: 'meinem',
    diffKind: 'ending',
  });
  await db.reviewLog.add({
    ts: NOW.getTime(),
    cardId: 'c1',
    skillTags: ['case.dat.after-verb'],
    rating: 2,
    verdict: 'near-miss',
    diffKind: 'ending',
    stateBefore: 0,
    stabilityAfter: 3.2,
    difficultyAfter: 5.1,
    elapsedDays: 0,
    scheduledDays: 1,
    latencyMs: 4200,
  });
  await db.drillLog.add({
    ts: NOW.getTime(),
    module: 'cognate',
    drill: 'guess-de',
    itemId: 'cog:t-s:water',
    skillTags: ['cognate.t-s'],
    correct: false,
    score: 0.66,
    answer: 'Watter',
    expected: 'Wasser',
    latencyMs: 3100,
  });
  const settings: Settings = { ...DEFAULT_SETTINGS, retention: 0.87, dailyNewLimit: 22 };
  await db.settings.put(settings);
}

describe('mock exam sittings', () => {
  // These were written to the database from Phase 7 onward but left out of the
  // envelope, so every export dropped them and every import deleted the ones
  // already stored. A sitting exists only to be compared with the same set
  // taken a month later, which made the omission a quiet way to destroy the
  // single thing it was for.
  const sitting = {
    setId: 'b2-set-1',
    ts: NOW.getTime(),
    lesen: { correct: 14, total: 20 },
    hoeren: { correct: 11, total: 15 },
    schreibenWords: 180,
    schreibenSelf: 3,
    minutesTaken: 92,
  };

  it('survives a round trip', async () => {
    await db.examAttempts.add(sitting);
    const json = await exportProgress(db);
    expect(JSON.parse(json).examAttempts).toHaveLength(1);

    await db.examAttempts.clear();
    const report = await importProgress(json, db);

    expect(report.examAttempts).toBe(1);
    const restored = await db.examAttempts.toArray();
    expect(restored).toHaveLength(1);
    expect(restored[0]?.lesen).toEqual({ correct: 14, total: 20 });
    expect(restored[0]?.schreibenSelf).toBe(3);
  });

  it('accepts an export written before they were included', async () => {
    await db.examAttempts.add(sitting);
    const envelope = JSON.parse(await exportProgress(db));
    delete envelope.examAttempts;

    const report = await importProgress(JSON.stringify(envelope), db);

    expect(report.examAttempts).toBe(0);
    // Replacing everything means replacing this too; the old export simply has
    // none, and that is the honest outcome rather than a merge.
    expect(await db.examAttempts.count()).toBe(0);
  });
});

describe('export', () => {
  it('writes a versioned envelope with every progress table', async () => {
    await seedProgress();
    const envelope = JSON.parse(await exportProgress(db));

    expect(envelope.app).toBe('sprachwerk');
    expect(envelope.schemaVersion).toBe(SCHEMA_VERSION);
    expect(envelope.cards).toHaveLength(2);
    expect(envelope.errors).toHaveLength(1);
    expect(envelope.reviewLog).toHaveLength(1);
    expect(envelope.drillLog).toHaveLength(1);
    expect(envelope.settings.retention).toBe(0.87);
    expect(typeof envelope.contentVersion).toBe('string');
    expect(() => new Date(envelope.exportedAt)).not.toThrow();
  });

  it('does not include content — that lives in /content', async () => {
    await seedProgress();
    const envelope = JSON.parse(await exportProgress(db));
    expect(envelope.sentences).toBeUndefined();
    expect(envelope.lexemes).toBeUndefined();
  });

  it('works on an empty database', async () => {
    const envelope = JSON.parse(await exportProgress(db));
    expect(envelope.cards).toEqual([]);
  });
});

describe('import', () => {
  it('round-trips progress without losing anything', async () => {
    await seedProgress();
    const json = await exportProgress(db);
    const before = await db.cards.toArray();

    await db.cards.clear();
    await db.errors.clear();
    await db.reviewLog.clear();

    const report = await importProgress(json, db);
    expect(report).toMatchObject({
      cards: 2,
      errors: 1,
      reviewLog: 1,
      drillLog: 1,
      contentVersionMatches: true,
    });

    const after = await db.cards.toArray();
    expect(after).toHaveLength(2);
    expect((await db.settings.get('app'))?.retention).toBe(0.87);
    expect((await db.settings.get('app'))?.dailyNewLimit).toBe(22);

    const originalDue = before.find((card) => card.id === 'c1')?.fsrs.due.getTime();
    const restoredDue = after.find((card) => card.id === 'c1')?.fsrs.due.getTime();
    expect(restoredDue).toBe(originalDue);
  });

  it('revives dates as Date objects, not strings', async () => {
    // A string `due` compares as never-due and silently stalls the scheduler.
    await seedProgress();
    const json = await exportProgress(db);
    await importProgress(json, db);

    const card = await db.cards.get('c1');
    expect(card?.fsrs.due).toBeInstanceOf(Date);
    expect(Number.isNaN(card?.fsrs.due.getTime())).toBe(false);
    if (card?.fsrs.last_review) {
      expect(card.fsrs.last_review).toBeInstanceOf(Date);
    }
  });

  it('replaces rather than merges', async () => {
    await seedProgress();
    const json = await exportProgress(db);

    await db.cards.put(reviewedCard('stale-card'));
    expect(await db.cards.count()).toBe(3);

    await importProgress(json, db);
    expect(await db.cards.count()).toBe(2);
    expect(await db.cards.get('stale-card')).toBeUndefined();
  });

  it('rejects text that is not JSON', async () => {
    await expect(importProgress('not json at all', db)).rejects.toThrow(/valid JSON/);
  });

  it('rejects JSON that is not a Sprachwerk export', async () => {
    await expect(importProgress('{"hello":"world"}', db)).rejects.toThrow(/Sprachwerk export/);
  });

  it('rejects an export from a newer schema version', async () => {
    await seedProgress();
    const envelope = JSON.parse(await exportProgress(db));
    envelope.schemaVersion = SCHEMA_VERSION + 1;
    await expect(importProgress(JSON.stringify(envelope), db)).rejects.toThrow(/newer version/);
  });

  it('flags a content-version mismatch instead of failing', async () => {
    await seedProgress();
    const envelope = JSON.parse(await exportProgress(db));
    envelope.contentVersion = 'some-other-content';
    const report = await importProgress(JSON.stringify(envelope), db);
    expect(report.contentVersionMatches).toBe(false);
    expect(report.importedContentVersion).toBe('some-other-content');
    expect(report.cards).toBe(2);
  });

  it('accepts a schema-v1 export that predates the drill log', async () => {
    await seedProgress();
    const envelope = JSON.parse(await exportProgress(db));
    delete envelope.drillLog;
    envelope.schemaVersion = 1;

    const report = await importProgress(JSON.stringify(envelope), db);
    expect(report.drillLog).toBe(0);
    expect(report.cards).toBe(2);
    expect(await db.drillLog.count()).toBe(0);
  });

  it('restores drill history so mastery survives a reinstall', async () => {
    await seedProgress();
    const json = await exportProgress(db);
    await db.drillLog.clear();

    await importProgress(json, db);
    const rows = await db.drillLog.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ itemId: 'cog:t-s:water', score: 0.66, correct: false });
  });

  it('fills in any setting the export predates', async () => {
    await seedProgress();
    const envelope = JSON.parse(await exportProgress(db));
    delete envelope.settings.leechThreshold;
    await importProgress(JSON.stringify(envelope), db);
    expect((await db.settings.get('app'))?.leechThreshold).toBe(DEFAULT_SETTINGS.leechThreshold);
  });

  it('leaves the database untouched when the envelope is rejected', async () => {
    await seedProgress();
    await expect(importProgress('{"app":"something-else"}', db)).rejects.toThrow();
    expect(await db.cards.count()).toBe(2);
    expect(await db.errors.count()).toBe(1);
  });
});

describe('the Reader and Audio tables (schema v4 and v5)', () => {
  async function seedReaderProgress(): Promise<void> {
    await db.lexemeState.bulkPut([
      { lemma: 'Haus', state: 'known', ts: 1, source: 'baseline' },
      { lemma: 'Strukturwandel', state: 'learning', ts: 2, source: 'manual' },
    ]);
    await db.importedTexts.put({
      id: 'imp-1',
      title: 'Pasted article',
      subtitle: 'Pasted today',
      cefr: 'B1',
      paragraphs: ['Die Bundesregierung hat neue Regeln beschlossen.'],
      wordCount: 6,
      questions: [],
      summary: '',
      glossary: [],
      imported: true,
      source: 'pasted',
    });
    await db.sentences.put({
      id: 'mined-abc-0001',
      de: 'Der Zug fährt ab.',
      en: '',
      cefr: 'B1',
      lexemeIds: [],
      clozeTargets: [{ start: 8, end: 13, text: 'fährt', tests: ['vocab.mined'] }],
      grammarTags: ['vocab.mined'],
      source: 'mined:r01',
    });
    await db.recordings.add({
      refId: 's001',
      ts: 1234,
      blob: new Blob([new Uint8Array([1, 2, 3, 250, 251, 252])], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
      durationMs: 1500,
      peaks: [0.1, 0.9, 0.4],
    });
  }

  it('round-trips lexeme state, keeping the manual/baseline distinction', async () => {
    await seedReaderProgress();
    const json = await exportProgress(db);
    await importProgress(json, db);

    const rows = await db.lexemeState.toArray();
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.lemma === 'Strukturwandel')?.source).toBe('manual');
    expect(rows.find((row) => row.lemma === 'Haus')?.state).toBe('known');
  });

  it('round-trips an imported text', async () => {
    await seedReaderProgress();
    await importProgress(await exportProgress(db), db);
    const text = await db.importedTexts.get('imp-1');
    expect(text?.paragraphs[0]).toContain('Bundesregierung');
    expect(text?.imported).toBe(true);
  });

  /**
   * Mined sentences are the one part of the sentences table that is progress
   * rather than content: they cannot be reproduced from /content, so losing them
   * on export would lose them for good.
   */
  it('round-trips a mined sentence with its offsets', async () => {
    await seedReaderProgress();
    await importProgress(await exportProgress(db), db);
    const sentence = await db.sentences.get('mined-abc-0001');
    expect(sentence).toBeDefined();
    const target = sentence!.clozeTargets[0]!;
    expect(sentence!.de.slice(target.start, target.end)).toBe('fährt');
  });

  it('does not export the seeded sentences, which /content reproduces', async () => {
    await seedReaderProgress();
    await db.sentences.put({
      id: 's001',
      de: 'Ein Satz aus dem Content.',
      en: 'A sentence from content.',
      cefr: 'A2',
      lexemeIds: [],
      clozeTargets: [{ start: 0, end: 3, text: 'Ein', tests: ['gender.assignment'] }],
      grammarTags: ['gender.assignment'],
    });
    const envelope = JSON.parse(await exportProgress(db));
    expect(envelope.minedSentences).toHaveLength(1);
    expect(envelope.minedSentences[0].id).toBe('mined-abc-0001');
  });

  it('round-trips a recording through base64 with its bytes intact', async () => {
    await seedReaderProgress();
    await importProgress(await exportProgress(db), db);

    const takes = await db.recordings.toArray();
    expect(takes).toHaveLength(1);
    expect(takes[0]?.mimeType).toBe('audio/webm');
    expect(takes[0]?.peaks).toEqual([0.1, 0.9, 0.4]);
    // High bytes are where a naive latin1 round-trip corrupts.
    const bytes = new Uint8Array(await takes[0]!.blob.arrayBuffer());
    expect([...bytes]).toEqual([1, 2, 3, 250, 251, 252]);
  });

  it('imports a v1 export that has none of these tables', async () => {
    await seedReaderProgress();
    const envelope = JSON.parse(await exportProgress(db));
    const v1 = {
      ...envelope,
      schemaVersion: 1,
      drillLog: undefined,
      lexemeState: undefined,
      importedTexts: undefined,
      minedSentences: undefined,
      recordings: undefined,
    };
    const report = await importProgress(JSON.stringify(v1), db);
    expect(report.lexemeState).toBe(0);
    expect(report.recordings).toBe(0);
    expect(await db.lexemeState.count()).toBe(0);
  });

  it('refuses an export from a newer schema', async () => {
    await seedReaderProgress();
    const envelope = JSON.parse(await exportProgress(db));
    envelope.schemaVersion = SCHEMA_VERSION + 1;
    await expect(importProgress(JSON.stringify(envelope), db)).rejects.toThrow(/newer version/);
  });
});

describe('suggestedFilename', () => {
  it('is dated and json', () => {
    expect(suggestedFilename(NOW)).toBe('sprachwerk-progress-2026-07-25.json');
  });
});
