import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SprachwerkDB } from './schema';
import { exportProgress } from './transfer';
import { backupMeta, readJournal } from './backupStore';
import {
  backupNow,
  compareProgress,
  fileIsAhead,
  fingerprintOf,
  localFingerprint,
  catchUp,
  restoreFrom,
  setSinkForTests,
  type BackupReadiness,
  type BackupSink,
} from './backup';
import { createScheduler } from '../srs/fsrs';
import { DEFAULT_SETTINGS, type ReviewCard } from '../types';

const NOW = new Date('2026-07-25T09:00:00Z');
const engine = createScheduler({ retention: 0.9, enableFuzz: false });

let db: SprachwerkDB;
let counter = 0;

/**
 * A folder, in memory. Keeps the rotated copy as a real folder would, so a test
 * can assert that the previous backup is still there after a bad write.
 */
function fakeSink(initial: string | null = null) {
  const state = {
    current: initial,
    previous: null as string | null,
    label: 'Backups' as string | null,
    readiness: 'ready' as BackupReadiness,
    writes: 0,
    failNextWrite: null as string | null,
  };

  const sink: BackupSink = {
    kind: 'folder',
    describe: async () => state.label,
    ready: async () => state.readiness,
    choose: async () => {
      state.label = 'Backups';
      state.readiness = 'ready';
      return state.label;
    },
    resume: async () => true,
    read: async () => state.current,
    write: async (json) => {
      if (state.failNextWrite) {
        const message = state.failNextWrite;
        state.failNextWrite = null;
        throw new Error(message);
      }
      if (state.current !== null) state.previous = state.current;
      state.current = json;
      state.writes += 1;
    },
    forget: async () => {
      state.current = null;
      state.label = null;
      state.readiness = 'unset';
    },
  };

  return { sink, state };
}

function card(id: string): ReviewCard {
  const { card: fsrs } = engine.apply(engine.newCard(NOW), 3, NOW);
  return {
    id,
    kind: 'cloze',
    refId: 's001',
    skillTags: ['case.dat.after-verb'],
    fsrs,
    suspended: false,
    leech: false,
    targetIndex: 0,
  };
}

/** `reviews` rows in the review log, which is what "progress" is measured by. */
async function study(reviews: number, database = db): Promise<void> {
  await database.cards.bulkPut([card('c1'), card('c2')]);
  for (let i = 0; i < reviews; i++) {
    await database.reviewLog.add({
      ts: NOW.getTime() + i * 1000,
      cardId: 'c1',
      skillTags: ['case.dat.after-verb'],
      rating: 3,
      verdict: 'correct',
      // Omitted, not null: errorLog.ts spreads the key in only when there is a
      // diff kind, and the envelope schema rejects an explicit null.
      stateBefore: 0,
      stabilityAfter: 3.2,
      difficultyAfter: 5.1,
      elapsedDays: 0,
      scheduledDays: 1,
      latencyMs: 4200,
    });
  }
  await database.settings.put({ ...DEFAULT_SETTINGS });
}

beforeEach(async () => {
  db = new SprachwerkDB(`sprachwerk-backup-${counter++}-${Date.now()}`);
  await db.open();
  await backupMeta.journal.clear();
});

afterEach(async () => {
  setSinkForTests(undefined);
  await db.delete();
  vi.useRealTimers();
});

describe('the overwrite guard', () => {
  it('refuses to replace a backup that holds more progress than this machine', async () => {
    // The scenario: a second Mac, or a reinstall, pointed at the folder that
    // already holds a year of work. Without this it would write twice and take
    // both the backup and its rotated copy with it.
    const rich = new SprachwerkDB(`sprachwerk-rich-${Date.now()}`);
    await rich.open();
    await study(40, rich);
    const established = await exportProgress(rich);
    await rich.delete();

    // One review, not none: a wholly empty machine is stopped earlier still, by
    // the floor that refuses to write anything at all before the first session.
    await study(1);
    const { sink, state } = fakeSink(established);

    const outcome = await backupNow({ sink, database: db });

    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') {
      expect(outcome.file.reviews).toBe(40);
      expect(outcome.local.reviews).toBe(1);
    }
    expect(state.writes).toBe(0);
    expect(state.current).toBe(established);
  });

  it('writes once this machine has caught up', async () => {
    const other = new SprachwerkDB(`sprachwerk-other-${Date.now()}`);
    await other.open();
    await study(3, other);
    const thin = await exportProgress(other);
    await other.delete();

    await study(9);
    const { sink, state } = fakeSink(thin);

    expect((await backupNow({ sink, database: db })).status).toBe('written');
    expect(state.writes).toBe(1);
    expect(fingerprintOf(state.current!)?.reviews).toBe(9);
  });

  it('overwrites when the learner forces it, having been shown the conflict', async () => {
    const other = new SprachwerkDB(`sprachwerk-forced-${Date.now()}`);
    await other.open();
    await study(40, other);
    const established = await exportProgress(other);
    await other.delete();

    await study(1);
    const { sink, state } = fakeSink(established);

    expect((await backupNow({ sink, database: db, force: true })).status).toBe('written');
    // The rotation is what makes forcing survivable.
    expect(state.previous).toBe(established);
  });

  it('does not let an unreadable file block backups forever', async () => {
    await study(5);
    const { sink, state } = fakeSink('this is not a backup');

    expect((await backupNow({ sink, database: db })).status).toBe('written');
    expect(state.previous).toBe('this is not a backup');
  });

  it('ignores card counts, which a fresh install already has in full', async () => {
    // Seeding gives a brand-new database the whole card set, so a fingerprint
    // that counted cards would rate an empty install equal to a year of work.
    await study(0);
    const fresh = await localFingerprint(db);
    expect(fresh.reviews).toBe(0);
    expect(fileIsAhead({ ...fresh, reviews: 1 }, fresh)).toBe(true);
    expect(fileIsAhead(fresh, { ...fresh, reviews: 1 })).toBe(false);
    expect(fileIsAhead(fresh, fresh)).toBe(false);
  });
});

describe('an empty machine', () => {
  it('never writes, even into a folder that looks empty', async () => {
    // A new Mac with a cloud folder that has not synced down yet sees no file.
    // Writing then puts an empty backup in, and the drive can carry that over
    // the real one. Refusing until something has been studied closes the whole
    // window.
    await study(0);
    const { sink, state } = fakeSink(null);

    expect(await backupNow({ sink, database: db })).toEqual({
      status: 'skipped',
      reason: 'nothing-yet',
    });
    expect(state.writes).toBe(0);
  });

  it('starts writing as soon as there is something to save', async () => {
    await study(1);
    const { sink, state } = fakeSink(null);

    expect((await backupNow({ sink, database: db })).status).toBe('written');
    expect(state.writes).toBe(1);
  });

  it('still lets the learner force it, having been told', async () => {
    await study(0);
    const { sink, state } = fakeSink(null);

    expect((await backupNow({ sink, database: db, force: true })).status).toBe('written');
    expect(state.writes).toBe(1);
  });
});

describe('divergence', () => {
  const base = { reviews: 0, errors: 0, drills: 0, writings: 0, takes: 0, exams: 0, latest: 0 };

  it('is not the same as the folder being ahead', () => {
    // 10 reviews and 1 writing in the folder against 500 reviews and none here.
    // A single total would call this "behind" and invite an overwrite that
    // cannot be undone.
    const file = { ...base, reviews: 10, writings: 1 };
    const local = { ...base, reviews: 500 };

    expect(compareProgress(file, local)).toBe('diverged');
    expect(fileIsAhead(file, local)).toBe(true);
  });

  it('names the three clean cases', () => {
    expect(compareProgress({ ...base, reviews: 5 }, { ...base })).toBe('file-ahead');
    expect(compareProgress({ ...base }, { ...base, reviews: 5 })).toBe('local-ahead');
    expect(compareProgress({ ...base, reviews: 5 }, { ...base, reviews: 5 })).toBe('same');
  });

  it('reports the relation on the conflict so the UI can word it', async () => {
    const other = new SprachwerkDB(`sprachwerk-div-${Date.now()}`);
    await other.open();
    await study(40, other);
    const established = await exportProgress(other);
    await other.delete();

    await study(2);
    const { sink } = fakeSink(established);

    const outcome = await backupNow({ sink, database: db });
    expect(outcome.status).toBe('conflict');
    if (outcome.status === 'conflict') expect(outcome.relation).toBe('file-ahead');
  });
});

describe('writing', () => {
  it('rotates the previous backup before writing the new one', async () => {
    await study(2);
    const { sink, state } = fakeSink();

    await backupNow({ sink, database: db });
    const first = state.current;

    await study(3);
    await backupNow({ sink, database: db });

    expect(state.previous).toBe(first);
    expect(state.current).not.toBe(first);
  });

  it('records the failure rather than throwing it at the caller', async () => {
    await study(2);
    const { sink, state } = fakeSink();
    state.failNextWrite = 'The disk is full.';

    const outcome = await backupNow({ sink, database: db });

    expect(outcome.status).toBe('failed');
    if (outcome.status === 'failed') expect(outcome.error).toBe('The disk is full.');
    expect((await readJournal()).lastError).toBe('The disk is full.');
  });

  it('does not silence the export reminder', async () => {
    // A copy in a folder is not the learner holding a copy. Letting an
    // automatic backup clear the banner would tell them they had taken one.
    await study(2);
    const { sink } = fakeSink();

    await backupNow({ sink, database: db });

    expect((await db.settings.get('app'))?.lastExportAt ?? null).toBeNull();
  });

  it('skips without complaint when no folder is set', async () => {
    await study(2);
    const { sink, state } = fakeSink();
    state.readiness = 'unset';

    const outcome = await backupNow({ sink, database: db });
    expect(outcome).toEqual({ status: 'skipped', reason: 'unset' });
  });

  it('skips when the browser wants a click before writing again', async () => {
    await study(2);
    const { sink, state } = fakeSink();
    state.readiness = 'needs-permission';

    expect(await backupNow({ sink, database: db })).toEqual({
      status: 'skipped',
      reason: 'needs-permission',
    });
  });

  it('collapses overlapping runs into one write', async () => {
    await study(4);
    const { sink, state } = fakeSink();

    const [a, b] = await Promise.all([
      backupNow({ sink, database: db }),
      backupNow({ sink, database: db }),
    ]);

    expect(state.writes).toBe(1);
    expect(a).toEqual(b);
  });
});

describe('catching up after a quit', () => {
  it('writes when the last session ended before the quiet period elapsed', async () => {
    await study(5);
    const { sink, state } = fakeSink();
    setSinkForTests(sink);

    // First launch backs up and records what it wrote.
    expect((await backupNow({ sink, database: db })).status).toBe('written');
    expect(state.writes).toBe(1);

    // More studying, then the app is quit before the timer fires.
    await study(4);

    expect((await catchUp(db)).status).toBe('written');
    expect(state.writes).toBe(2);
  });

  it('does nothing when the folder already holds exactly this', async () => {
    await study(5);
    const { sink, state } = fakeSink();
    setSinkForTests(sink);

    await backupNow({ sink, database: db });
    expect(await catchUp(db)).toEqual({ status: 'skipped', reason: 'unchanged' });
    expect(state.writes).toBe(1);
  });

  it('stays quiet when there is no sink at all', async () => {
    setSinkForTests(null);
    expect(await catchUp(db)).toEqual({ status: 'skipped', reason: 'no-sink' });
  });
});

describe('restore', () => {
  it('brings the folder copy back into an empty machine', async () => {
    const other = new SprachwerkDB(`sprachwerk-restore-${Date.now()}`);
    await other.open();
    await study(12, other);
    const established = await exportProgress(other);
    await other.delete();

    await study(0);
    const { sink } = fakeSink(established);

    const outcome = await restoreFrom(sink, db);

    expect(outcome.status).toBe('restored');
    expect(await db.reviewLog.count()).toBe(12);
  });

  it('says the folder is empty rather than failing', async () => {
    const { sink } = fakeSink(null);
    expect(await restoreFrom(sink, db)).toEqual({ status: 'empty' });
  });

  it('reports a corrupt file instead of wiping what is here', async () => {
    await study(7);
    const { sink } = fakeSink('{ not json');

    const outcome = await restoreFrom(sink, db);

    expect(outcome.status).toBe('failed');
    expect(await db.reviewLog.count()).toBe(7);
  });
});

describe('fingerprintOf', () => {
  it('reads an envelope without importing it', async () => {
    await study(6);
    const mark = fingerprintOf(await exportProgress(db));
    expect(mark?.reviews).toBe(6);
    expect(mark?.latest).toBeGreaterThan(0);
  });

  it('returns null for anything that is not one', () => {
    expect(fingerprintOf('')).toBeNull();
    expect(fingerprintOf('{}')).toBeNull();
    expect(fingerprintOf(JSON.stringify({ app: 'something-else' }))).toBeNull();
  });
});
