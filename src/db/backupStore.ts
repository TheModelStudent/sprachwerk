/**
 * Bookkeeping for the backup folder, in a database of its own.
 *
 * WHY NOT IN `sprachwerk`
 *
 * Adding a store to the main database means bumping its Dexie version, and the
 * dev build, the installed release and every `--probe` run all open the same
 * database under the same origin. The moment any one of them opens it at a
 * higher version, every older build fails with Dexie's `VersionError` — which,
 * to the person holding four months of review history, is indistinguishable
 * from losing all of it. On the web the same thing happens whenever a stale
 * service worker serves the previous bundle.
 *
 * The main database's version is also the export envelope's version, and
 * importing replaces whole tables, so a folder handle parked in there would be
 * wiped by a restore — the one moment it is needed most.
 *
 * So this is a second, tiny database that the exporter never looks at and the
 * importer never touches. It holds one directory handle and a journal of the
 * last attempt. Losing it costs the user one click to re-pick their folder.
 */
import Dexie, { type Table } from 'dexie';

/** Where backups go. `handle` is only set by the browser sink. */
export interface BackupTarget {
  id: 'app';
  /**
   * A `FileSystemDirectoryHandle`. Structured-cloneable, so IndexedDB can hold
   * it, but it is not JSON and must never reach the exporter. Typed as unknown
   * because the File System Access types are absent in Safari and in the
   * WKWebView build, where this row is never written at all.
   */
  handle?: unknown;
  /** What to show in Settings: a folder name, or a path from the native side. */
  label: string;
  chosenAt: number;
}

/** The last attempt, so Settings and the dashboard can tell the truth. */
export interface BackupJournal {
  id: 'app';
  lastOkAt: number | null;
  lastBytes: number | null;
  /** Human-readable reason the last attempt failed, or null if it succeeded. */
  lastError: string | null;
  lastTriedAt: number | null;
  /**
   * The progress fingerprint at the last successful write, as JSON.
   *
   * This is what makes a backup survive the app being quit. The automatic
   * trigger is a quiet period, so closing the app a minute after the last card
   * loses that write and nothing would ever notice. On the next launch the
   * current fingerprint is compared with this one, and a difference means work
   * was done that never reached the folder.
   */
  lastWrote: string | null;
}

export class BackupMetaDB extends Dexie {
  target!: Table<BackupTarget, string>;
  journal!: Table<BackupJournal, string>;

  constructor(name = 'sprachwerk-backup') {
    super(name);
    this.version(1).stores({ target: 'id', journal: 'id' });
  }
}

export const backupMeta = new BackupMetaDB();

export const EMPTY_JOURNAL: BackupJournal = {
  id: 'app',
  lastOkAt: null,
  lastBytes: null,
  lastError: null,
  lastTriedAt: null,
  lastWrote: null,
};

export async function readTarget(meta: BackupMetaDB = backupMeta): Promise<BackupTarget | null> {
  return (await meta.target.get('app')) ?? null;
}

export async function writeTarget(
  target: Omit<BackupTarget, 'id'>,
  meta: BackupMetaDB = backupMeta,
): Promise<void> {
  await meta.target.put({ ...target, id: 'app' });
}

export async function clearTarget(meta: BackupMetaDB = backupMeta): Promise<void> {
  await meta.target.delete('app');
}

export async function readJournal(meta: BackupMetaDB = backupMeta): Promise<BackupJournal> {
  return (await meta.journal.get('app')) ?? EMPTY_JOURNAL;
}

export async function writeJournal(
  patch: Partial<Omit<BackupJournal, 'id'>>,
  meta: BackupMetaDB = backupMeta,
): Promise<BackupJournal> {
  const next: BackupJournal = { ...(await readJournal(meta)), ...patch, id: 'app' };
  await meta.journal.put(next);
  return next;
}
