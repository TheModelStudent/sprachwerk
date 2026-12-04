/**
 * The browser sink: writes through the File System Access API.
 *
 * SUPPORT IS NARROW, AND THIS IS FEATURE-DETECTED FOR THAT REASON
 *
 * Chrome and Edge have `showDirectoryPicker`. Safari does not, and neither does
 * the WKWebView the macOS build runs in — which is fine, because that build
 * uses the native sink instead. Brave ships it but has historically gated it.
 * Where it is missing there is simply no sink, and Settings offers the manual
 * export it always had rather than a button that cannot work.
 *
 * A directory handle is structured-cloneable, so it survives in IndexedDB
 * across sessions — but the *permission* does not. On a new session
 * `queryPermission` answers `'prompt'`, and `requestPermission` must be called
 * from a user gesture. So an automatic backup cannot silently resume: the app
 * has to say that backups are paused and let the learner click once. Saying so
 * is the honest behaviour; retrying in the background would just fail quietly,
 * which is exactly the failure mode this whole feature exists to remove.
 */
import type { BackupReadiness, BackupSink } from './backup';
import { clearTarget, readTarget, writeTarget } from './backupStore';

const CURRENT = 'sprachwerk-progress.json';
const PREVIOUS = 'sprachwerk-progress.previous.json';

/** The slice of the File System Access API this file uses. */
interface DirectoryHandle {
  name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>;
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
}

interface FileHandle {
  getFile(): Promise<Blob>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

interface PickerWindow {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }) => Promise<DirectoryHandle>;
}

export function folderSinkSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function';
}

async function handle(): Promise<DirectoryHandle | null> {
  const target = await readTarget();
  return (target?.handle as DirectoryHandle | undefined) ?? null;
}

/** Read a file that may not exist, without treating absence as a failure. */
async function readFile(dir: DirectoryHandle, name: string): Promise<string | null> {
  try {
    const file = await dir.getFileHandle(name);
    return await (await file.getFile()).text();
  } catch {
    return null;
  }
}

export function folderSink(): BackupSink | null {
  if (!folderSinkSupported()) return null;

  return {
    kind: 'folder',

    async describe() {
      return (await readTarget())?.label ?? null;
    },

    async ready(): Promise<BackupReadiness> {
      const dir = await handle();
      if (!dir) return 'unset';
      try {
        return (await dir.queryPermission({ mode: 'readwrite' })) === 'granted'
          ? 'ready'
          : 'needs-permission';
      } catch {
        return 'needs-permission';
      }
    },

    async choose() {
      const picker = (window as PickerWindow).showDirectoryPicker;
      if (!picker) return null;
      let dir: DirectoryHandle;
      try {
        dir = await picker({ mode: 'readwrite', startIn: 'documents' });
      } catch {
        return null; // the learner cancelled the picker
      }
      if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') return null;
      await writeTarget({ handle: dir, label: dir.name, chosenAt: Date.now() });
      return dir.name;
    },

    async resume() {
      const dir = await handle();
      if (!dir) return false;
      // Must be called from a click. Calling it anywhere else resolves to
      // 'denied' without showing anything.
      return (await dir.requestPermission({ mode: 'readwrite' })) === 'granted';
    },

    async read() {
      const dir = await handle();
      if (!dir) return null;
      return readFile(dir, CURRENT);
    },

    async write(json: string) {
      const dir = await handle();
      if (!dir) throw new Error('No backup folder has been chosen.');

      // Rotate first. One bad write — a full disk, a crash mid-save — would
      // otherwise take the only copy with it.
      const existing = await readFile(dir, CURRENT);
      if (existing !== null) {
        const previous = await (await dir.getFileHandle(PREVIOUS, { create: true })).createWritable();
        await previous.write(existing);
        await previous.close();
      }

      const current = await (await dir.getFileHandle(CURRENT, { create: true })).createWritable();
      await current.write(json);
      await current.close();
    },

    async forget() {
      await clearTarget();
    },
  };
}
