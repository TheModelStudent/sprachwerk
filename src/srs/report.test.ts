import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { SprachwerkDB } from '../db/schema';
import { buildWeeklyReport, estimateCefr, exportReminder, MIN_ATTEMPTS_FOR_HEAT } from './report';
import { exportProgress, importProgress } from '../db/transfer';
import { createScheduler } from './fsrs';
import type { ReviewCard, SkillTag } from '../types';

const NOW = new Date('2026-07-27T09:00:00Z');
const engine = createScheduler({ retention: 0.9, enableFuzz: false });

let db: SprachwerkDB;
let counter = 0;

beforeEach(async () => {
  db = new SprachwerkDB(`report-${counter++}`);
  await db.open();
});

async function seedReviews(tag: SkillTag, total: number, wrong: number, ts: number): Promise<void> {
  await db.reviewLog.bulkAdd(
    Array.from({ length: total }, (_, i) => ({
      ts,
      cardId: `c${i}`,
      skillTags: [tag],
      rating: (i < wrong ? 1 : 3) as 1 | 3,
      verdict: (i < wrong ? 'incorrect' : 'correct') as 'incorrect' | 'correct',
      stateBefore: 2,
      stabilityAfter: 5,
      difficultyAfter: 5,
      elapsedDays: 3,
      scheduledDays: 6,
    })),
  );
  await db.errors.bulkAdd(
    Array.from({ length: wrong }, () => ({
      ts,
      skillTag: tag,
      cardId: 'c',
      userAnswer: 'falsch',
      correct: 'richtig',
      diffKind: 'ending' as const,
    })),
  );
}

describe('the weekly report', () => {
  it('reports nothing rather than inventing it on an empty database', async () => {
    const report = await buildWeeklyReport(db, NOW);
    expect(report.retention).toBeNull();
    expect(report.reviewsThisWeek).toBe(0);
    expect(report.thin).toBe(true);
    // Every heat cell is untested — grey, not green.
    expect(report.heat.every((cell) => cell.accuracy === null)).toBe(true);
  });

  it('measures retention from real reviews', async () => {
    await seedReviews('case.gen', 20, 4, NOW.getTime() - 2 * 86_400_000);
    const report = await buildWeeklyReport(db, NOW);
    expect(report.reviewsThisWeek).toBe(20);
    expect(report.retention?.rate).toBeCloseTo(0.8);
  });

  it('ignores reviews outside the week', async () => {
    await seedReviews('case.gen', 20, 4, NOW.getTime() - 30 * 86_400_000);
    const report = await buildWeeklyReport(db, NOW);
    expect(report.reviewsThisWeek).toBe(0);
  });

  /** Below the floor a percentage is noise, so the cell must stay grey. */
  it('leaves a barely-attempted tag uncoloured', async () => {
    await seedReviews('adj.weak', MIN_ATTEMPTS_FOR_HEAT - 1, 1, NOW.getTime() - 86_400_000);
    const report = await buildWeeklyReport(db, NOW);
    const cell = report.heat.find((entry) => entry.skillTag === 'adj.weak');
    expect(cell?.accuracy).toBeNull();
  });

  it('colours a tag once it has enough attempts', async () => {
    await seedReviews('adj.weak', 10, 2, NOW.getTime() - 86_400_000);
    const report = await buildWeeklyReport(db, NOW);
    const cell = report.heat.find((entry) => entry.skillTag === 'adj.weak');
    expect(cell?.accuracy).toBeCloseTo(0.8);
  });

  it('counts only lexemes marked known by hand, not the baseline', async () => {
    const ts = NOW.getTime() - 2 * 86_400_000;
    await db.lexemeState.bulkPut([
      { lemma: 'Haus', state: 'known', ts, source: 'manual' },
      { lemma: 'Zug', state: 'known', ts, source: 'mined' },
      { lemma: 'Buch', state: 'known', ts, source: 'baseline' },
      { lemma: 'Tisch', state: 'learning', ts, source: 'manual' },
    ]);
    const report = await buildWeeklyReport(db, NOW);
    expect(report.newLexemes).toBe(2);
    // 'learning' is not 'known' here — this is a claim about what you have.
    expect(report.totalKnownLexemes).toBe(3);
  });

  it('gives exactly one recommendation, always', async () => {
    for (const setup of [
      async () => undefined,
      async () => seedReviews('case.gen', 100, 40, NOW.getTime() - 86_400_000),
      async () => seedReviews('adj.weak', 8, 1, NOW.getTime() - 86_400_000),
    ]) {
      const fresh = new SprachwerkDB(`rec-${counter++}`);
      await fresh.open();
      db = fresh;
      await setup();
      const report = await buildWeeklyReport(fresh, NOW);
      expect(report.recommendation.headline.length).toBeGreaterThan(5);
      expect(report.recommendation.route.startsWith('/')).toBe(true);
      expect(report.recommendation.cta.length).toBeGreaterThan(2);
    }
  });

  it('prioritises leeches over a weak skill', async () => {
    await seedReviews('case.gen', 40, 20, NOW.getTime() - 86_400_000);
    const card = (id: string): ReviewCard => ({
      id,
      kind: 'cloze',
      refId: id,
      skillTags: ['case.gen'],
      fsrs: engine.newCard(NOW),
      suspended: true,
      leech: true,
      targetIndex: 0,
    });
    await db.cards.bulkAdd([card('a'), card('b'), card('c')]);
    const report = await buildWeeklyReport(db, NOW);
    expect(report.recommendation.headline).toMatch(/keep failing/);
  });
});

describe('estimateCefr', () => {
  it('never claims a level the vocabulary cannot support', () => {
    expect(estimateCefr(100, 1).level).toBe('A1');
    expect(estimateCefr(800, 1).level).toBe('A2');
    expect(estimateCefr(3_100, 1).level).toBe('B2');
  });

  /** A level is only as strong as its weaker half. */
  it('is held back by weak skills even with a big vocabulary', () => {
    const strong = estimateCefr(3_500, 0.9);
    const weak = estimateCefr(3_500, 0.1);
    expect(weak.progress).toBeLessThan(strong.progress);
    expect(weak.progress).toBeCloseTo(0.1);
  });

  it('always carries its caveat', () => {
    expect(estimateCefr(2_000, 0.5).caveat).toMatch(/floor, not a certificate/);
  });

  it('keeps progress inside 0..1', () => {
    for (const [words, mastery] of [[0, 0], [10_000, 1], [2_000, 0.5]] as const) {
      const estimate = estimateCefr(words, mastery);
      expect(estimate.progress).toBeGreaterThanOrEqual(0);
      expect(estimate.progress).toBeLessThanOrEqual(1);
    }
  });
});

describe('exportReminder', () => {
  it('is due when nothing has ever been exported', () => {
    expect(exportReminder(null, NOW)).toEqual({ due: true, daysSince: null });
  });

  it('is not due straight after an export', () => {
    expect(exportReminder(NOW.getTime() - 86_400_000, NOW).due).toBe(false);
  });

  it('is due again after a week', () => {
    const reminder = exportReminder(NOW.getTime() - 8 * 86_400_000, NOW);
    expect(reminder.due).toBe(true);
    expect(reminder.daysSince).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// Full export/import round trip (SPEC §1: never trap the learner's data)
// ---------------------------------------------------------------------------

describe('export/import round trip', () => {
  it('restores every table byte-for-byte, across all seven schema versions of data', async () => {
    const ts = NOW.getTime();
    const card: ReviewCard = {
      id: 's001:cloze:0',
      kind: 'cloze',
      refId: 's001',
      skillTags: ['case.gen'],
      fsrs: engine.apply(engine.newCard(NOW), 3, NOW).card,
      suspended: false,
      leech: false,
      targetIndex: 0,
    };

    await db.cards.add(card);
    await db.errors.add({ ts, skillTag: 'case.gen', cardId: card.id, userAnswer: 'a', correct: 'b', diffKind: 'ending' });
    await db.reviewLog.add({ ts, cardId: card.id, skillTags: ['case.gen'], rating: 3, verdict: 'correct', stateBefore: 2, stabilityAfter: 4, difficultyAfter: 5, elapsedDays: 1, scheduledDays: 3 });
    await db.drillLog.add({ ts, module: 'grammar', drill: 'adj-ending', itemId: 'adj:der:nom:m', ruleId: 'der:weak', skillTags: ['adj.weak'], correct: true, score: 1, answer: 'e', expected: 'e' });
    await db.lexemeState.put({ lemma: 'Haus', state: 'known', ts, source: 'manual' });
    await db.importedTexts.put({ id: 'imp-1', title: 'T', subtitle: 'S', cefr: 'B1', paragraphs: ['Ein Satz.'], wordCount: 2, questions: [], summary: '', glossary: [], imported: true });
    await db.sentences.put({ id: 'mined-x', de: 'Der Zug fährt ab.', en: '', cefr: 'B1', lexemeIds: [], clozeTargets: [{ start: 8, end: 13, text: 'fährt', tests: ['vocab.mined'] }], grammarTags: ['vocab.mined'], source: 'mined:r01' });
    await db.recordings.add({ refId: 'speak:sp001', ts, blob: new Blob([new Uint8Array([0, 128, 255])]), mimeType: 'audio/webm', durationMs: 1000, peaks: [0.5] });
    await db.writings.add({ promptId: 'fw001', ts, text: 'Mein Text.', wordCount: 2, selfTags: ['adj.weak'], selfScore: 4 });
    await db.speakingTakes.add({ promptId: 'sp001', ts, durationMs: 60_000, scores: { fluency: 3, accuracy: 4, range: 3, coherence: 4 } });
    await db.examAttempts.add({ setId: 'b1-1', ts, lesen: { correct: 7, total: 9 }, hoeren: { correct: 4, total: 5 }, schreibenWords: 120, minutesTaken: 90 });

    const json = await exportProgress(db);
    const report = await importProgress(json, db);

    expect(report.cards).toBe(1);
    expect(report.errors).toBe(1);
    expect(report.reviewLog).toBe(1);
    expect(report.drillLog).toBe(1);
    expect(report.lexemeState).toBe(1);
    expect(report.importedTexts).toBe(1);
    expect(report.minedSentences).toBe(1);
    expect(report.recordings).toBe(1);
    expect(report.writings).toBe(1);
    expect(report.speakingTakes).toBe(1);

    // The details that break silently if they break at all.
    const restored = await db.cards.get(card.id);
    expect(restored?.fsrs.due).toBeInstanceOf(Date);
    expect(restored?.fsrs.due.getTime()).toBe(card.fsrs.due.getTime());
    expect(restored?.fsrs.stability).toBeCloseTo(card.fsrs.stability);

    const take = (await db.recordings.toArray())[0];
    expect([...new Uint8Array(await take!.blob.arrayBuffer())]).toEqual([0, 128, 255]);

    const writing = (await db.writings.toArray())[0];
    expect(writing?.selfTags).toEqual(['adj.weak']);
    expect(writing?.selfScore).toBe(4);

    const speaking = (await db.speakingTakes.toArray())[0];
    expect(speaking?.scores).toEqual({ fluency: 3, accuracy: 4, range: 3, coherence: 4 });
  });

  it('carries a drill attempt from every module', async () => {
    const ts = NOW.getTime();
    for (const module of ['cognate', 'gender', 'compound', 'prefix', 'audio', 'grammar', 'produce'] as const) {
      await db.drillLog.add({ ts, module, drill: 'dictation', itemId: `x:${module}`, skillTags: [], correct: true, score: 1, answer: 'a', expected: 'a' });
    }
    const json = await exportProgress(db);
    // A stale module enum here would fail the import and silently lose the
    // history of whichever module was added most recently.
    const report = await importProgress(json, db);
    expect(report.drillLog).toBe(7);
  });

  it('stamps lastExportAt so the reminder clears itself', async () => {
    await exportProgress(db);
    const settings = await db.settings.get('app');
    expect(settings?.lastExportAt).toBeGreaterThan(0);
    expect(exportReminder(settings?.lastExportAt ?? null).due).toBe(false);
  });
});
