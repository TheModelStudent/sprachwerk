/**
 * Asking the browser not to delete the learner's work.
 *
 * WHY THIS FILE EXISTS
 *
 * By default a web app's IndexedDB is *best-effort* storage. The browser is
 * free to throw it away, and will:
 *
 *  - under storage pressure, evicting least-recently-used origins first;
 *  - in Safari, after 7 days without a visit, because ITP deletes all
 *    script-writable storage for sites the user has not interacted with.
 *
 * Nothing warns the learner, and there is no recovery. For an app whose entire
 * value is months of accumulated review history, that is the single worst
 * failure available, and it is silent.
 *
 * `navigator.storage.persist()` moves the origin to *persistent* storage, which
 * the browser will not evict automatically — only the user can clear it. It is
 * one call and it was never being made. Measured on the deployed build before
 * this file existed: `persisted: false`.
 *
 * WHAT IT DOES NOT FIX
 *
 * Persistence is not a backup. The user can still clear site data, the disk can
 * still die, and the grant is per-origin, so the browser build and the macOS
 * app hold separate stores. Export remains the only portable copy, which is why
 * the weekly nudge stays.
 *
 * THE macOS APP IS A SEPARATE CASE, AND IT LIES
 *
 * Measured inside the built app (`Sprachwerk --probe`):
 *
 *     origin: sprachwerk://app   storageApi: true   quotaMB: 19661
 *     persistedBefore: false     persistReturned: false   persistedAfter: false
 *     markerFromPreviousRun: 2026-12-03T18:08:47.133Z
 *
 * So WKWebView answers `false` to both calls, while the marker written in an
 * earlier launch is still there. The flag is not a statement about eviction in
 * an app container — the data lives in the app's own WebsiteData directory and
 * nothing reclaims it. Trusting the flag would show "At risk" and Safari's
 * 7-day warning to someone running a native app where neither applies, and the
 * Protect button would advise them to use the macOS build they are already in.
 *
 * Hence the fourth state. It is decided from `location.protocol`, which is the
 * real origin and cannot drift from the build the way an env flag can.
 */

export type PersistState =
  /** Running inside the macOS app, where eviction does not apply. */
  | 'app-container'
  /** The browser has promised not to evict this origin. */
  | 'persistent'
  /** Storage works, but the browser may delete it without asking. */
  | 'best-effort'
  /** No Storage API — assume best-effort and say so. */
  | 'unsupported';

export interface StorageStatus {
  state: PersistState;
  /** Bytes currently used, where the browser will say. */
  usage: number | null;
  /** Bytes the origin is allowed, where the browser will say. */
  quota: number | null;
}

/**
 * True inside the macOS wrapper. The scheme is registered by
 * `BundleSchemeHandler` in macos/Sprachwerk.swift and is permanent — changing
 * it would orphan every learner's database, so it is safe to key off.
 */
function inAppContainer(): boolean {
  return typeof location !== 'undefined' && location.protocol === 'sprachwerk:';
}

function supported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage !== 'undefined' &&
    typeof navigator.storage.persist === 'function'
  );
}

/**
 * Ask for persistent storage, once, and report what we ended up with.
 *
 * Browsers answer this differently and none of them promise a grant:
 * Chrome and Edge decide from engagement signals (installed as an app,
 * bookmarked, frequently visited) and may silently refuse; Firefox prompts the
 * user; Safari grants it for installed web apps. So the result is *reported*,
 * never assumed — `storageStatus()` is what the UI shows, and it tells the
 * truth either way rather than claiming the data is safe.
 *
 * Failures are swallowed deliberately. This runs during boot, and a browser
 * that throws on a storage query must not stop the app from starting.
 */
export async function requestPersistence(): Promise<StorageStatus> {
  // Asking would be answered `false` and would make the app accuse itself.
  if (inAppContainer()) return { ...(await measure()), state: 'app-container' };
  if (!supported()) return { state: 'unsupported', usage: null, quota: null };

  try {
    // Asking again when it is already granted is a no-op, but skipping the
    // request avoids a pointless permission prompt in Firefox on every load.
    const already = await navigator.storage.persisted();
    const granted = already || (await navigator.storage.persist());
    return { ...(await measure()), state: granted ? 'persistent' : 'best-effort' };
  } catch {
    return { state: 'unsupported', usage: null, quota: null };
  }
}

/** Current state without asking for anything. */
export async function storageStatus(): Promise<StorageStatus> {
  if (inAppContainer()) return { ...(await measure()), state: 'app-container' };
  if (!supported()) return { state: 'unsupported', usage: null, quota: null };
  try {
    const persisted = await navigator.storage.persisted();
    return { ...(await measure()), state: persisted ? 'persistent' : 'best-effort' };
  } catch {
    return { state: 'unsupported', usage: null, quota: null };
  }
}

async function measure(): Promise<{ usage: number | null; quota: number | null }> {
  if (typeof navigator?.storage?.estimate !== 'function') return { usage: null, quota: null };
  try {
    const estimate = await navigator.storage.estimate();
    return { usage: estimate.usage ?? null, quota: estimate.quota ?? null };
  } catch {
    return { usage: null, quota: null };
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * What to tell the learner, in one sentence, for each state.
 *
 * The tone and glyph travel with the copy because the palette rule is that a
 * verdict hue never carries meaning on its own — it is always paired with a
 * glyph and a word, so the state survives greyscale and colour blindness.
 */
export const PERSIST_COPY: Record<
  PersistState,
  { label: string; detail: string; tone: string; glyph: string }
> = {
  'app-container': {
    label: 'Protected',
    tone: 'text-ok',
    glyph: '\u2713',
    detail:
      'This is the macOS app, so your progress lives in the app\u2019s own storage rather than a browser cache. Nothing evicts it, and it survives quitting, relaunching and rebuilding the app. It will not survive this Mac, though — that is what the backup folder above is for.',
  },
  persistent: {
    label: 'Protected',
    tone: 'text-ok',
    glyph: '\u2713',
    detail:
      'The browser has agreed not to delete this data on its own. Only you can clear it. Keep exporting anyway — a disk can still fail.',
  },
  'best-effort': {
    label: 'At risk',
    tone: 'text-bad',
    glyph: '!',
    detail:
      'The browser has not granted persistent storage, so it may delete your progress when disk space runs low, and Safari deletes it after 7 days without a visit. Export now, and consider installing the app — browsers grant persistence far more readily to installed apps.',
  },
  unsupported: {
    label: 'Unknown',
    tone: 'text-almost',
    glyph: '?',
    detail:
      'This browser does not report whether your data is protected from automatic deletion. Treat it as at risk and export regularly.',
  },
};
