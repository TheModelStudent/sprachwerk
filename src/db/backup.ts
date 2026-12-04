/**
 * Automatic backup of all progress to a folder the learner picks.
 *
 * WHY
 *
 * Everything lives in one IndexedDB database on one machine, and the browser is
 * allowed to delete it (see `persist.ts`: the request is routinely refused).
 * There has been an export button the whole time, but a copy that only exists
 * when someone remembers to click is not a backup. Point this at a folder
 * inside iCloud Drive, Dropbox or Google Drive and the progress reaches the
 * other machine as a side effect of a drive that already syncs — with no
 * account, no server, and nothing of the learner's passing through anything
 * belonging to this project.
 *
 * WHAT IT IS NOT
 *
 * This is backup and restore, not merge. Two machines studying in the same
 * period will not be reconciled: the folder holds one file, and restoring takes
 * whichever is there. The guard below refuses to overwrite a file that is ahead
 * of this machine, which turns silent loss into a visible conflict, but it
 * cannot combine them. Say so plainly in the UI rather than implying sync.
 *
 * THE SHAPE
 *
 * A `BackupSink` is the only thing that differs between hosts: the macOS app
 * writes through its Swift wrapper, a browser writes through the File System
 * Access API, and everywhere else there is no sink at all. Everything that
 * decides *whether* and *when* to write lives here, once. If a server sync is
 * ever added, it is one more sink and none of this policy changes.
 */
import { db, type SprachwerkDB } from './schema';
import { envelopeSchema, exportProgress, importProgress, type ImportReport } from './transfer';
import { readJournal, writeJournal, type BackupJournal } from './backupStore';

export type BackupReadiness =
  /** A destination is set and writable right now. */
  | 'ready'
  /** This host can back up, but no folder has been chosen. */
  | 'unset'
  /** A folder was chosen, but the browser wants a click before writing again. */
  | 'needs-permission'
  /** No way to write a file without the learner driving it. */
  | 'unavailable';

export interface BackupSink {
  readonly kind: 'native' | 'folder';
  /** Folder name or path for display, or null when nothing is chosen. */
  describe(): Promise<string | null>;
  ready(): Promise<BackupReadiness>;
  /** Prompt for a folder. Resolves to its label, or null if cancelled. */
  choose(): Promise<string | null>;
  /** Re-request permission after a browser restart. True if writing may resume. */
  resume(): Promise<boolean>;
  /** The backup already in the folder, or null if there is none. */
  read(): Promise<string | null>;
  /** Rotate the current file to `.previous` and write this one. */
  write(json: string): Promise<void>;
  forget(): Promise<void>;
}

/**
 * How much work a copy of the data represents.
 *
 * Only tables that grow through studying are counted. Cards are deliberately
 * excluded: seeding creates the full set on first run, so a brand-new install
 * has just as many as a database with a year of history, and comparing them
 * would call the empty one equal.
 */
export interface Fingerprint {
  reviews: number;
  errors: number;
  drills: number;
  writings: number;
  takes: number;
  exams: number;
  /** Most recent activity timestamp, 0 when there has been none. */
  latest: number;
}

export const EMPTY_FINGERPRINT: Fingerprint = {
  reviews: 0,
  errors: 0,
  drills: 0,
  writings: 0,
  takes: 0,
  exams: 0,
  latest: 0,
};

function maxTs(rows: ReadonlyArray<{ ts?: number }>): number {
  let latest = 0;
  for (const row of rows) if (typeof row.ts === 'number' && row.ts > latest) latest = row.ts;
  return latest;
}

export async function localFingerprint(database: SprachwerkDB = db): Promise<Fingerprint> {
  const [reviews, errors, drills, writings, takes, exams, lastReview] = await Promise.all([
    database.reviewLog.count(),
    database.errors.count(),
    database.drillLog.count(),
    database.writings.count(),
    database.speakingTakes.count(),
    database.examAttempts.count(),
    database.reviewLog.orderBy('ts').last(),
  ]);
  return {
    reviews,
    errors,
    drills,
    writings,
    takes,
    exams,
    latest: lastReview?.ts ?? 0,
  };
}

/** The same measurement taken from a backup file, without importing it. */
export function fingerprintOf(json: string): Fingerprint | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const result = envelopeSchema.safeParse(parsed);
  if (!result.success) return null;
  const envelope = result.data;
  return {
    reviews: envelope.reviewLog.length,
    errors: envelope.errors.length,
    drills: envelope.drillLog.length,
    writings: envelope.writings.length,
    takes: envelope.speakingTakes.length,
    exams: envelope.examAttempts.length,
    latest: maxTs(envelope.reviewLog),
  };
}

const AXES = ['reviews', 'errors', 'drills', 'writings', 'takes', 'exams'] as const;

export type Relation =
  /** The folder holds work this machine does not. */
  | 'file-ahead'
  /** This machine holds work the folder does not. Safe to write. */
  | 'local-ahead'
  /** Each side has something the other lacks. Nothing can merge them. */
  | 'diverged'
  | 'same';

/**
 * How the folder's copy stands against this machine's.
 *
 * The case this exists for: a second Mac, or a reinstall, pointed at the folder
 * that already holds a year of work. It has a full set of seeded cards and no
 * history, so without this its first automatic write would replace the real
 * backup and the next would replace the rotated copy behind it. Two writes,
 * everything gone.
 *
 * Compared axis by axis rather than by a single total, because the totals can
 * tie while the contents differ. That also means `diverged` is a real answer
 * and has to be named: a folder with ten reviews and one piece of writing is
 * not simply "behind" a machine with five hundred reviews and none, and calling
 * it that would invite someone to overwrite work they cannot get back.
 */
export function compareProgress(file: Fingerprint, local: Fingerprint): Relation {
  const fileAhead = AXES.some((axis) => file[axis] > local[axis]);
  const localAhead = AXES.some((axis) => local[axis] > file[axis]);
  if (fileAhead && localAhead) return 'diverged';
  if (fileAhead) return 'file-ahead';
  if (localAhead) return 'local-ahead';
  return 'same';
}

/** True when writing would lose something the folder has and this machine lacks. */
export function fileIsAhead(file: Fingerprint, local: Fingerprint): boolean {
  const relation = compareProgress(file, local);
  return relation === 'file-ahead' || relation === 'diverged';
}

/** Nothing has been studied here yet. */
export function isEmpty(mark: Fingerprint): boolean {
  return AXES.every((axis) => mark[axis] === 0);
}

export type BackupOutcome =
  | { status: 'written'; bytes: number }
  | {
      status: 'skipped';
      reason: 'no-sink' | 'unset' | 'needs-permission' | 'unchanged' | 'nothing-yet';
    }
  | { status: 'conflict'; file: Fingerprint; local: Fingerprint; relation: Relation }
  | { status: 'failed'; error: string };

let inFlight: Promise<BackupOutcome> | null = null;

/**
 * Write a backup now, unless doing so would destroy a better one.
 *
 * `force` is for the learner pressing the button after reading the conflict:
 * they have been told the folder holds more than this machine does, and they
 * have said to overwrite it anyway. Nothing automatic ever passes it.
 */
export async function backupNow(
  options: { sink?: BackupSink | null; force?: boolean; database?: SprachwerkDB } = {},
): Promise<BackupOutcome> {
  // Exports are not cheap once recordings exist, and the debounce can still
  // coincide with a manual press. One at a time, and the second caller gets the
  // first one's answer.
  if (inFlight) return inFlight;
  const run = runBackup(options);
  inFlight = run;
  try {
    return await run;
  } finally {
    inFlight = null;
  }
}

async function runBackup({
  sink,
  force = false,
  database = db,
}: { sink?: BackupSink | null; force?: boolean; database?: SprachwerkDB }): Promise<BackupOutcome> {
  const target = sink === undefined ? activeSink() : sink;
  if (!target) return { status: 'skipped', reason: 'no-sink' };

  const readiness = await target.ready();
  if (readiness === 'unavailable') return { status: 'skipped', reason: 'no-sink' };
  if (readiness === 'unset') return { status: 'skipped', reason: 'unset' };
  if (readiness === 'needs-permission') return { status: 'skipped', reason: 'needs-permission' };

  await writeJournal({ lastTriedAt: Date.now() });

  try {
    if (!force) {
      const local = await localFingerprint(database);

      // Nothing studied here yet, so there is nothing worth writing and a real
      // risk in writing it. A folder in a synced drive on a machine that has
      // just been set up may not have pulled the backup down: the folder reads
      // as empty, an empty backup goes in, and the drive carries that over the
      // real one. Refusing until there is something to save removes the whole
      // window.
      if (isEmpty(local)) return { status: 'skipped', reason: 'nothing-yet' };

      const existing = await target.read();
      if (existing !== null) {
        const fileMark = fingerprintOf(existing);
        // An unreadable file is not a reason to refuse: it is corrupt or from
        // another app, and the rotation keeps it anyway.
        if (fileMark && fileIsAhead(fileMark, local)) {
          const relation = compareProgress(fileMark, local);
          await writeJournal({
            lastError:
              relation === 'diverged'
                ? 'That folder and this machine each hold work the other does not.'
                : 'The backup in that folder holds more progress than this machine.',
          });
          return { status: 'conflict', file: fileMark, local, relation };
        }
      }
    }

    // `stamp: false` — a folder copy is not the learner taking a copy they
    // hold, so it must not silence the export reminder.
    const json = await exportProgress(database, { stamp: false });
    await target.write(json);
    const bytes = new Blob([json]).size;
    await writeJournal({
      lastOkAt: Date.now(),
      lastBytes: bytes,
      lastError: null,
      lastWrote: JSON.stringify(await localFingerprint(database)),
    });
    return { status: 'written', bytes };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await writeJournal({ lastError: message });
    return { status: 'failed', error: message };
  }
}

/**
 * Write anything the last session did not manage to.
 *
 * The automatic trigger is a quiet period after the last change, which means
 * quitting shortly after the last card loses that write — and with nothing to
 * catch it, a learner who always closes the app promptly would never be backed
 * up at all while the UI said everything was fine. This runs once at boot and
 * compares what is here with what was last written.
 */
export async function catchUp(database: SprachwerkDB = db): Promise<BackupOutcome> {
  const sink = activeSink();
  if (!sink) return { status: 'skipped', reason: 'no-sink' };

  const journal = await readJournal();
  // Never written: either no folder yet, or a first run. backupNow decides
  // which, and its guard is what protects an established folder.
  if (journal.lastWrote !== null) {
    const current = JSON.stringify(await localFingerprint(database));
    if (current === journal.lastWrote) return { status: 'skipped', reason: 'unchanged' };
  }
  return backupNow({ database });
}

export type RestoreOutcome =
  | { status: 'restored'; report: ImportReport }
  | { status: 'empty' }
  | { status: 'failed'; error: string };

/** Read the folder's backup back into this machine, replacing what is here. */
export async function restoreFrom(
  sink: BackupSink,
  database: SprachwerkDB = db,
): Promise<RestoreOutcome> {
  try {
    const json = await sink.read();
    if (json === null) return { status: 'empty' };
    return { status: 'restored', report: await importProgress(json, database) };
  } catch (error) {
    return { status: 'failed', error: error instanceof Error ? error.message : String(error) };
  }
}

export async function backupState(): Promise<{
  readiness: BackupReadiness;
  label: string | null;
  journal: BackupJournal;
}> {
  const sink = activeSink();
  const [readiness, label, journal] = await Promise.all([
    sink ? sink.ready() : Promise.resolve<BackupReadiness>('unavailable'),
    sink ? sink.describe() : Promise.resolve(null),
    readJournal(),
  ]);
  return { readiness, label, journal };
}

// --- host selection ---------------------------------------------------------

let resolved: BackupSink | null | undefined;

/** Overrides the host sink. Tests only. */
export function setSinkForTests(sink: BackupSink | null | undefined): void {
  resolved = sink;
}

/**
 * The sink this host can offer, decided once.
 *
 * Set by `installSink` at boot rather than imported here, so that neither host
 * implementation is pulled into the bundle of the other — the browser build
 * must not carry the WebKit bridge, and the app build must not carry a File
 * System Access path that WKWebView does not implement.
 */
export function activeSink(): BackupSink | null {
  return resolved ?? null;
}

export function installSink(sink: BackupSink | null): void {
  resolved = sink;
}
