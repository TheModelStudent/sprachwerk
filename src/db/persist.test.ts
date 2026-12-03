import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatBytes,
  PERSIST_COPY,
  requestPersistence,
  storageStatus,
  type PersistState,
} from './persist';

/**
 * These tests exist because the states are decided from two globals that the
 * app cannot control, and getting the answer wrong is user-visible and
 * alarming: the macOS app reports `persisted: false` while its data demonstrably
 * survives relaunch, so trusting that flag would show a native-app user "At
 * risk" plus a Safari warning that cannot apply to them.
 */

type FakeStorage = Partial<{
  persisted: () => Promise<boolean>;
  persist: () => Promise<boolean>;
  estimate: () => Promise<{ usage?: number; quota?: number }>;
}>;

function stub(protocol: string, storage: FakeStorage | null): void {
  vi.stubGlobal('location', { protocol });
  vi.stubGlobal('navigator', storage === null ? {} : { storage });
}

const estimate = async () => ({ usage: 2048, quota: 1024 * 1024 });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('persist', () => {
  it('reports the app container without asking the API', async () => {
    const persist = vi.fn(async () => false);
    stub('sprachwerk:', { persisted: async () => false, persist, estimate });

    const status = await requestPersistence();

    expect(status.state).toBe('app-container');
    expect(status.usage).toBe(2048);
    // Asking is what makes the app accuse itself: WKWebView answers false.
    expect(persist).not.toHaveBeenCalled();
  });

  it('does not ask again when the browser already granted persistence', async () => {
    const persist = vi.fn(async () => true);
    stub('https:', { persisted: async () => true, persist, estimate });

    expect((await requestPersistence()).state).toBe('persistent');
    // Re-asking re-prompts on every load in Firefox.
    expect(persist).not.toHaveBeenCalled();
  });

  it('asks when not yet granted, and believes the answer', async () => {
    stub('https:', { persisted: async () => false, persist: async () => true, estimate });
    expect((await requestPersistence()).state).toBe('persistent');

    stub('https:', { persisted: async () => false, persist: async () => false, estimate });
    expect((await requestPersistence()).state).toBe('best-effort');
  });

  it('never claims protection it cannot verify', async () => {
    stub('https:', null);
    expect((await requestPersistence()).state).toBe('unsupported');
    expect((await storageStatus()).state).toBe('unsupported');

    // A browser that throws on a storage query must not take the app down with
    // it, and must not be reported as safe.
    stub('https:', {
      persisted: async () => {
        throw new Error('denied');
      },
      persist: async () => true,
      estimate,
    });
    expect((await requestPersistence()).state).toBe('unsupported');
  });

  it('reads state without requesting it', async () => {
    const persist = vi.fn(async () => true);
    stub('https:', { persisted: async () => false, persist, estimate });

    expect((await storageStatus()).state).toBe('best-effort');
    expect(persist).not.toHaveBeenCalled();
  });

  it('survives a browser that reports no usage figures', async () => {
    stub('https:', { persisted: async () => true, persist: async () => true });
    const status = await storageStatus();
    expect(status.state).toBe('persistent');
    expect(status.usage).toBeNull();
  });

  it('gives every state a word and a glyph, never hue alone', () => {
    const states: PersistState[] = ['app-container', 'persistent', 'best-effort', 'unsupported'];
    for (const state of states) {
      const copy = PERSIST_COPY[state];
      expect(copy.label).toBeTruthy();
      expect(copy.glyph).toBeTruthy();
      expect(copy.detail.length).toBeGreaterThan(40);
    }
    // The two safe states must not be dressed as warnings, nor the reverse.
    expect(PERSIST_COPY['app-container'].tone).toBe('text-ok');
    expect(PERSIST_COPY.persistent.tone).toBe('text-ok');
    expect(PERSIST_COPY['best-effort'].tone).toBe('text-bad');
  });

  it('formats bytes at each boundary', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1 kB');
    expect(formatBytes(1024 * 1024 - 1)).toBe('1024 kB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(3.3 * 1024 * 1024)).toBe('3.3 MB');
  });
});
