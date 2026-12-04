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
  fileIsAhead,
  fingerprintOf,
  localFingerprint,
  restoreFrom,
  type BackupOutcome,
  type BackupReadiness,
  type Fingerprint,
} from '../db/backup';
import type { BackupJournal } from '../db/backupStore';
import { EMPTY_JOURNAL } from '../db/backupStore';

export interface BackupView {
  /** False where this host cannot write a file without the learner driving it. */
  available: boolean;
  readiness: BackupReadiness;
  label: string | null;
  journal: BackupJournal;
  /** Set when the folder holds more progress than this machine does. */
  conflict: { file: Fingerprint; local: Fingerprint } | null;
  busy: boolean;
}

const INITIAL: BackupView = {
  available: false,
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
  restore: () => Promise<string>;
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
        if (fileIsAhead(file, local)) conflict = { file, local };
      }
    }
    setView({
      available: true,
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
        await activeSink()?.choose();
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
        if (!sink) return 'There is no backup folder on this device.';
        const outcome = await restoreFrom(sink);
        if (outcome.status === 'empty') return 'That folder holds no backup yet.';
        if (outcome.status === 'failed') return `Could not restore: ${outcome.error}`;
        const { report } = outcome;
        return `Restored ${report.cards} cards and ${report.reviewLog} reviews. Reload to see them.`;
      }),

    forget: () =>
      withBusy(async () => {
        await activeSink()?.forget();
      }),
  };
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
