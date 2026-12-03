import { useEffect, useState } from 'react';
import { Router } from './router';
import { seed } from './db/seed';
import { useSettings } from './store/settings';

type BootState = { status: 'booting' } | { status: 'ready' } | { status: 'failed'; message: string };

export function App() {
  const [boot, setBoot] = useState<BootState>({ status: 'booting' });
  const loadSettings = useSettings((state) => state.load);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await loadSettings();
        const report = await seed();
        if (cancelled) return;
        if (import.meta.env.DEV) {
          console.info(
            `[seed] ${report.sentences} sentences, +${report.cardsCreated} cards, ` +
              `${report.cardsOrphaned} orphaned, content ${report.contentVersion}`,
          );
        }
        setBoot({ status: 'ready' });
      } catch (error) {
        if (cancelled) return;
        setBoot({
          status: 'failed',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadSettings]);

  if (boot.status === 'booting') {
    return <div className="p-10 text-sm text-ink-600">…</div>;
  }

  if (boot.status === 'failed') {
    return (
      <div className="mx-auto max-w-2xl p-10">
        <h1 className="text-sm font-medium text-bad">Sprachwerk could not start</h1>
        <pre className="mt-3 whitespace-pre-wrap rounded border border-ink-700 bg-ink-900 p-4 font-mono text-2xs leading-relaxed text-ink-300">
          {boot.message}
        </pre>
        <p className="mt-3 text-2xs text-ink-500">
          If this mentions content/sentences.json, run <code>npm run validate:content</code> for the
          full list.
        </p>
      </div>
    );
  }

  return <Router />;
}
