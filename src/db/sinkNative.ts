/**
 * The macOS sink: writes through the Swift wrapper.
 *
 * `macos/Sprachwerk.swift` registers a `WKScriptMessageHandlerWithReply` named
 * `backup`, so `postMessage` here returns a promise that resolves with the real
 * result or rejects with a message fit to show the learner.
 *
 * The folder and both filenames live on the Swift side and are never named
 * from here. That is deliberate: a filename crossing this boundary would be a
 * path-traversal hole for anything that ever ran inside the web view.
 */
import type { BackupReadiness, BackupSink } from './backup';

interface ReplyHandler {
  postMessage(body: unknown): Promise<unknown>;
}

function bridge(): ReplyHandler | null {
  if (typeof window === 'undefined') return null;
  const handlers = (
    window as unknown as {
      webkit?: { messageHandlers?: Record<string, ReplyHandler | undefined> };
    }
  ).webkit?.messageHandlers;
  return handlers?.backup ?? null;
}

async function call(op: string, extra: Record<string, unknown> = {}): Promise<unknown> {
  const handler = bridge();
  if (!handler) throw new Error('The backup bridge is not available in this build.');
  return handler.postMessage({ op, ...extra });
}

/** Null when not running inside the wrapper, so the browser sink can be tried. */
export function nativeSink(): BackupSink | null {
  if (!bridge()) return null;

  return {
    kind: 'native',

    async describe() {
      const label = await call('describe');
      return typeof label === 'string' ? label : null;
    },

    async ready(): Promise<BackupReadiness> {
      // The native side answers false both when nothing is chosen and when the
      // folder has gone, so the label distinguishes them: no label means it was
      // never set, a label with no write access means it moved or was locked.
      const [writable, label] = await Promise.all([call('ready'), call('describe')]);
      if (writable === true) return 'ready';
      return typeof label === 'string' ? 'needs-permission' : 'unset';
    },

    async choose() {
      const label = await call('choose');
      return typeof label === 'string' ? label : null;
    },

    async resume() {
      // Nothing to re-grant: an app container keeps its bookmark across
      // launches. A failure here is a missing folder, not a lapsed permission.
      return (await call('ready')) === true;
    },

    async read() {
      const json = await call('read');
      return typeof json === 'string' ? json : null;
    },

    async write(json: string) {
      await call('write', { json });
    },

    async forget() {
      await call('forget');
    },
  };
}
