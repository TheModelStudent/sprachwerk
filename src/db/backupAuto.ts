/**
 * When a backup actually happens.
 *
 * THE TRIGGER IS A DEBOUNCE, NOT A PAGE-UNLOAD HOOK
 *
 * The obvious place to write a backup is when the app closes, and it does not
 * work: exporting and writing are both async, `pagehide` does not wait for a
 * promise, and Cmd-Q gives the page no time at all. A backup that only runs on
 * exit is a backup that never runs.
 *
 * So it runs while the app is open: a quiet period after the last thing the
 * learner did. `visibilitychange` is used as well, but only to bring a pending
 * write forward — a hidden page usually gets to finish, and if it does not, the
 * debounce will fire on the next visit instead. Nothing depends on it.
 *
 * WHICH TABLES COUNT
 *
 * Only tables that grow through studying. `cards` is excluded even though it is
 * progress: seeding writes the whole set on first run, so hooking it would fire
 * a backup during boot, before the learner has done anything, on every install.
 * `settings` is excluded for the same reason, and because the exporter writes
 * to it — which would make each backup trigger the next one forever.
 */
import { db } from './schema';
import { backupNow, catchUp, activeSink } from './backup';

/** Long enough that a review session is one write, not forty. */
const QUIET_MS = 120_000;

const WATCHED = [
  'reviewLog',
  'errors',
  'drillLog',
  'writings',
  'speakingTakes',
  'examAttempts',
  'lexemeState',
  'importedTexts',
  'recordings',
] as const;

let timer: ReturnType<typeof setTimeout> | null = null;
let pending = false;
let started = false;

function flush(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  if (!pending) return;
  pending = false;
  // Failures are recorded in the journal and surfaced by the UI; there is
  // nothing useful to do with them here, and throwing out of a Dexie hook
  // would take the write that triggered it down too.
  void backupNow();
}

function nudge(): void {
  pending = true;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(flush, QUIET_MS);
}

/**
 * Idempotent: React's development double-mount calls it twice, and hooking the
 * same table twice would double every backup.
 */
export function startAutoBackup(): void {
  if (started || !activeSink()) return;
  started = true;

  for (const table of WATCHED) {
    db[table].hook('creating', nudge);
    db[table].hook('updating', nudge);
    db[table].hook('deleting', nudge);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  // Whatever the last session did not get to write. Deferred past first paint:
  // this reads every progress table and can export megabytes.
  setTimeout(() => void catchUp(), 4_000);
}

/** Write whatever is outstanding now. For the moment a session ends. */
export function flushBackup(): void {
  flush();
}
