import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The trigger is the part that can fail silently and completely: everything
 * else is tested, but if nothing ever calls `backupNow` the learner has a
 * Settings page that says "✓ never" forever. These tests fix the two ways that
 * happens — the quiet period not firing, and boot writing a backup before any
 * studying has been done.
 */
const backupNow = vi.fn(async () => ({ status: 'written', bytes: 10 }) as const);
const catchUp = vi.fn(async () => ({ status: 'skipped', reason: 'unchanged' }) as const);
const activeSink = vi.fn(() => ({ kind: 'folder' }) as never);

vi.mock('./backup', () => ({ backupNow, catchUp, activeSink }));

const { db } = await import('./schema');
const { startAutoBackup, flushBackup } = await import('./backupAuto');

beforeAll(async () => {
  // Opened on real timers: Dexie and fake-indexeddb both drive work through
  // the event loop, and faking it before the database is open deadlocks the
  // open request itself.
  await db.open();
});

beforeEach(() => {
  // Only setTimeout, so Dexie's microtasks and setImmediate still run while a
  // test fast-forwards the quiet period.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  backupNow.mockClear();
  catchUp.mockClear();
  startAutoBackup(); // idempotent by design; React mounts it twice in dev
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the automatic trigger', () => {
  // First, deliberately. startAutoBackup only installs its hooks and its boot
  // timer once — a second call is a no-op, which is what makes React's
  // development double-mount harmless — so the boot behaviour is only
  // observable on the first test to advance the clock.
  it('asks at boot for whatever the last session did not get to write', async () => {
    await vi.advanceTimersByTimeAsync(5_000);
    expect(catchUp).toHaveBeenCalledTimes(1);
    expect(backupNow).not.toHaveBeenCalled();
  });

  it('writes once after the quiet period, however many cards were graded', async () => {
    for (let i = 0; i < 20; i++) {
      await db.reviewLog.add({
        ts: Date.now() + i,
        cardId: 'c1',
        skillTags: ['case.dat.after-verb'],
        rating: 3,
        verdict: 'correct',
        stateBefore: 0,
        stabilityAfter: 3,
        difficultyAfter: 5,
        elapsedDays: 0,
        scheduledDays: 1,
        latencyMs: 1000,
      });
    }

    expect(backupNow).not.toHaveBeenCalled(); // still inside the quiet period
    await vi.advanceTimersByTimeAsync(130_000);
    expect(backupNow).toHaveBeenCalledTimes(1);
  });

  it('does not fire for seeded cards, which every install writes at boot', async () => {
    await db.cards.bulkPut([
      {
        id: 'seeded',
        kind: 'cloze',
        refId: 's001',
        skillTags: ['case.dat.after-verb'],
        fsrs: { due: new Date(), stability: 0, difficulty: 0, elapsed_days: 0,
                scheduled_days: 0, reps: 0, lapses: 0, state: 0, learning_steps: 0 },
        suspended: false,
        leech: false,
        targetIndex: 0,
      } as never,
    ]);
    await db.sentences.bulkPut([
      { id: 's900', de: 'Ein Satz.', en: 'A sentence.', level: 'A2', tags: [] } as never,
    ]);

    await vi.advanceTimersByTimeAsync(130_000);
    expect(backupNow).not.toHaveBeenCalled();
  });

  it('does not fire when settings are written, which the exporter itself does', async () => {
    // Hooking settings would make every backup trigger the next one forever.
    const settings = await db.settings.get('app');
    await db.settings.put({ ...(settings ?? { id: 'app' }), lastExportAt: Date.now() } as never);

    await vi.advanceTimersByTimeAsync(130_000);
    expect(backupNow).not.toHaveBeenCalled();
  });

  it('writes immediately when a session ends, without waiting out the timer', async () => {
    await db.errors.add({
      ts: Date.now(),
      skillTag: 'case.dat.after-verb',
      cardId: 'c1',
      userAnswer: 'x',
      correct: 'y',
      diffKind: 'ending',
    });

    flushBackup();
    expect(backupNow).toHaveBeenCalledTimes(1);

    // And the cancelled timer does not fire a second one behind it.
    await vi.advanceTimersByTimeAsync(130_000);
    expect(backupNow).toHaveBeenCalledTimes(1);
  });

  it('does nothing when there is nothing outstanding', async () => {
    flushBackup();
    expect(backupNow).not.toHaveBeenCalled();
  });

});
