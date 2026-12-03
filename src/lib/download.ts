/**
 * Saving a generated file, in the one way that works in every engine the app
 * runs in — a browser tab, a dock-installed PWA, and the WKWebView inside the
 * macOS wrapper.
 *
 * This exists because the obvious four lines are subtly wrong in two ways, and
 * they were wrong in three places before this file:
 *
 * 1. **The revoke races the save.** `URL.revokeObjectURL(url)` immediately
 *    after `anchor.click()` tears the blob down while the engine may still be
 *    reading it. Chrome gets away with it; WebKit — which is what the macOS
 *    wrapper and an installed PWA both use — can deliver a zero-byte file or no
 *    file at all. The revoke is therefore deferred, and the delay is generous
 *    because the only cost of being late is a few kB held for a moment longer,
 *    whereas the cost of being early is the learner's entire progress export
 *    silently coming out empty.
 *
 * 2. **A detached anchor is not reliably clickable.** Some engines ignore a
 *    synthetic click on an element that was never in the document, so the
 *    anchor is attached and then removed.
 *
 * Export is the one escape hatch for every piece of data in this app, so it is
 * worth the extra care: a failed export is invisible until the day it matters.
 */

/** How long the blob URL is kept alive after the click. */
const REVOKE_DELAY_MS = 60_000;

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

export function saveJson(json: string, filename: string): void {
  saveBlob(new Blob([json], { type: 'application/json' }), filename);
}
