/**
 * The backup folder, as the UI sees it.
 *
 * Settings and the dashboard both need the same four facts — is there a folder,
 * can it be written to right now, when did it last work, and is the copy in it
 * worth more than what is here — so they are read in one place rather than
 * twice with two chances to disagree.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  activeSink,
  backupNow,
  backupState,
  compareProgress,
  fileIsAhead,
  fingerprintOf,
  localFingerprint,
  restoreFrom,
  type BackupOutcome,
  type BackupReadiness,
  type Fingerprint,
  type Relation,
} from '../db/backup';
import type { BackupJournal } from '../db/backupStore';
import { EMPTY_JOURNAL, writeJournal } from '../db/backupStore';

export interface BackupView {
  /** False where this host cannot write a file without the learner driving it. */
  available: boolean;
  /** Which host is writing, so the copy can describe the real cause. */
  kind: 'native' | 'folder' | null;
  readiness: BackupReadiness;
  label: string | null;
  journal: BackupJournal;
  /** Set when writing would lose something only the folder has. */
  conflict: { file: Fingerprint; local: Fingerprint; relation: Relation } | null;
  busy: boolean;
}

const INITIAL: BackupView = {
  available: false,
  kind: null,
  readiness: 'unavailable',
  label: null,
  journal: EMPTY_JOURNAL,
  conflict: null,
  busy: false,
};

export function useBackup(): BackupView & {
  refresh: () => Promise<void>;
  choose: () => Promise<void>;
  resume: () => Promise<void>;
  run: (options?: { force?: boolean }) => Promise<BackupOutcome | null>;
  restore: () => Promise<{ ok: boolean; text: string }>;
  forget: () => Promise<void>;
} {
  const [view, setView] = useState<BackupView>(INITIAL);

  const refresh = useCallback(async () => {
    const sink = activeSink();
    if (!sink) {
      setView({ ...INITIAL, available: false });
      return;
    }
    const state = await backupState();

    // Reading the folder means pulling the whole backup across and running it
    // through zod — tens of megabytes once there are recordings — so it is not
    // done on every mount. It is only worth doing in the one case it exists
    // for: this machine has never successfully written to that folder, which
    // is exactly a reinstall or a second machine pointed at an established
    // one. After a successful write the folder is ours, and a conflict can
    // only appear if another machine writes to it — which `backupNow` catches
    // before overwriting anything, and records in the journal.
    const neverWritten = state.journal.lastOkAt === null;
    const lastWasConflict = state.journal.lastError !== null && state.journal.lastOkAt !== null;

    let conflict: BackupView['conflict'] = null;
    if (state.readiness === 'ready' && (neverWritten || lastWasConflict)) {
      const existing = await sink.read();
      const file = existing === null ? null : fingerprintOf(existing);
      if (file) {
        const local = await localFingerprint();
        if (fileIsAhead(file, local)) {
          conflict = { file, local, relation: compareProgress(file, local) };
        }
      }
    }
    setView({
      available: true,
      kind: sink.kind,
      readiness: state.readiness,
      label: state.label,
      journal: state.journal,
      conflict,
      busy: false,
    });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const withBusy = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T> => {
      setView((current) => ({ ...current, busy: true }));
      try {
        return await work();
      } finally {
        await refresh();
      }
    },
    [refresh],
  );

  return {
    ...view,

    refresh,

    choose: () =>
      withBusy(async () => {
        const picked = await activeSink()?.choose();
        if (!picked) return;
        // The journal described the previous folder. Keeping it would show a
        // red failure, or a green tick, for a folder that has never been
        // written to.
        await writeJournal({ ...EMPTY_JOURNAL });
        // Write immediately rather than waiting for the next change: a folder
        // chosen and then left empty looks exactly like a folder that is not
        // working. The guard still refuses to clobber an established backup.
        await backupNow();
      }),

    // Must run inside the click: the File System Access permission prompt is
    // only shown during a user gesture, and resolves to 'denied' outside one.
    resume: () =>
      withBusy(async () => {
        await activeSink()?.resume();
      }),

    run: (options = {}) => withBusy(async () => backupNow({ force: options.force })),

    restore: () =>
      withBusy(async () => {
        const sink = activeSink();
        if (!sink) return { ok: false, text: 'There is no backup folder on this device.' };
        const outcome = await restoreFrom(sink);
        if (outcome.status === 'empty') {
          return { ok: false, text: 'That folder holds no backup yet.' };
        }
        if (outcome.status === 'failed') {
          return { ok: false, text: `Could not restore: ${outcome.error}` };
        }
        const { report } = outcome;
        return {
          ok: true,
          text: `Restored ${report.cards} cards and ${report.reviewLog} reviews. Reload to see them.`,
        };
      }),

    forget: () =>
      withBusy(async () => {
        await activeSink()?.forget();
        await writeJournal({ ...EMPTY_JOURNAL });
      }),
  };
}

/** Why backups are paused, in the terms of the host doing the writing. */
export function pausedReason(kind: BackupView['kind']): string {
  return kind === 'native'
    ? 'That folder cannot be reached. It may have been deleted or renamed, or it may be on a drive that is not mounted \u2014 reconnect it, or choose another folder with Change.'
    : 'The browser needs one click before it will write to that folder again. It drops the permission each time it restarts; the macOS app does not.';
}

/** "4 minutes ago", for a timestamp that is usually very recent. */
export function sinceLabel(at: number | null, now: number = Date.now()): string {
  if (at === null) return 'never';
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}
