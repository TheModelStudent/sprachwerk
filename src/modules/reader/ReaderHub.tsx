/**
 * The text list (SPEC §3.5 requirement 4).
 *
 * Coverage is shown BEFORE the text is opened and the default sort is by "just
 * right", because choosing what to read next is the decision this module exists
 * to make. A text you can read 96% of teaches you the other 4%; one you can read
 * 70% of teaches you nothing but frustration.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadLexicon, loadReaderTexts, readerSources } from '../../content/load';
import { rankTexts, type RankedText } from '../../engine/coverage';
import { baselineLexemeState, CEFR_ORDER, hasBaseline, lexemeStateMap } from '../../db/lexemes';
import { db } from '../../db/schema';
import { useHotkeys } from '../../lib/hotkeys';
import { CoverageMeter } from './CoverageMeter';
import type { Cefr, KnownState, ReaderText } from '../../types';

type Sort = 'just-right' | 'level' | 'length';

function useRankedTexts(): { rows: RankedText[]; loading: boolean; reload: () => void } {
  const [rows, setRows] = useState<RankedText[]>([]);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const texts = [...loadReaderTexts(), ...(await db.importedTexts.toArray())];
      const states = await lexemeStateMap();
      const stateOf = (lemma: string): KnownState => states.get(lemma) ?? 'unknown';

      // Each text lemmatises against its OWN glossary, so a word defined only in
      // the coal piece does not count as dictionary-known while reading another.
      const ranked = texts.map((text) => {
        const sources = readerSources(text);
        return rankTexts([text], { ...sources.lemmatise, stateOf })[0]!;
      });
      if (!cancelled) {
        setRows(
          ranked.sort(
            (a, b) =>
              a.coverage.distanceFromIdeal - b.coverage.distanceFromIdeal ||
              a.coverage.ratio - b.coverage.ratio,
          ),
        );
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return { rows, loading, reload: () => setNonce((n) => n + 1) };
}

function Baseline({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState<Cefr | null>(null);

  const apply = async (level: Cefr): Promise<void> => {
    setBusy(level);
    await baselineLexemeState(loadLexicon(), level);
    setBusy(null);
    onDone();
  };

  return (
    <div className="rounded-lg border border-ink-700 bg-ink-900 p-5">
      <h2 className="text-sm font-medium text-ink-100">Set a starting point</h2>
      <p className="mt-1.5 max-w-lg text-2xs leading-relaxed text-ink-400">
        Coverage is measured against the words you know, so the meter needs somewhere to start.
        Pick the level you can already read comfortably and everything at or below it is marked
        known. This is an <em className="not-italic text-ink-300">assumption</em>, not a
        measurement — correct it by marking words as you read, and those corrections are never
        overwritten if you redo this.
      </p>
      <div className="mt-4 flex gap-2">
        {CEFR_ORDER.map((level) => (
          <button
            key={level}
            type="button"
            disabled={busy !== null}
            onClick={() => void apply(level)}
            className="btn flex-1 justify-center disabled:opacity-50"
          >
            {busy === level ? '…' : level}
          </button>
        ))}
      </div>
    </div>
  );
}

function TextRow({ row, onOpen }: { row: RankedText; onOpen: (text: ReaderText) => void }) {
  const { text, coverage, verdict } = row;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(text)}
        className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-ink-850"
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate text-sm text-ink-100">{text.title}</span>
            <span className="shrink-0 font-mono text-2xs text-ink-600">{text.cefr}</span>
            {text.imported && (
              <span className="shrink-0 rounded bg-ink-800 px-1 font-mono text-2xs text-ink-400">
                imported
              </span>
            )}
          </span>
          <span className="mt-0.5 block truncate text-2xs text-ink-500">{text.subtitle}</span>
        </span>
        <span className="shrink-0 font-mono text-2xs tabular-nums text-ink-600">
          {text.wordCount}w
        </span>
        <CoverageMeter coverage={coverage} verdict={verdict} compact />
      </button>
    </li>
  );
}

export function ReaderHub() {
  const navigate = useNavigate();
  const { rows, loading, reload } = useRankedTexts();
  const [needsBaseline, setNeedsBaseline] = useState(false);
  const [sort, setSort] = useState<Sort>('just-right');

  useEffect(() => {
    void hasBaseline().then((has) => setNeedsBaseline(!has));
  }, []);

  const sorted = useMemo(() => {
    const copy = [...rows];
    if (sort === 'level') {
      return copy.sort(
        (a, b) =>
          CEFR_ORDER.indexOf(a.text.cefr) - CEFR_ORDER.indexOf(b.text.cefr) ||
          a.text.id.localeCompare(b.text.id),
      );
    }
    if (sort === 'length') return copy.sort((a, b) => a.text.wordCount - b.text.wordCount);
    return copy;
  }, [rows, sort]);

  const open = (text: ReaderText): void => navigate(`/read/${text.id}`);
  const best = rows.find((row) => row.verdict === 'just-right') ?? rows[0];

  useHotkeys({
    Enter: () => {
      if (best) open(best.text);
    },
    i: () => navigate('/read/import'),
  });

  const sorts: { id: Sort; label: string }[] = [
    { id: 'just-right', label: 'Just right' },
    { id: 'level', label: 'Level' },
    { id: 'length', label: 'Length' },
  ];

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-6">
        <h1 className="text-lg font-medium text-ink-50">Reader</h1>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-400">
          Read something you understand 95-98% of. Click any word for a gloss built from the
          gender rules, the compound splitter and the sound laws. Press{' '}
          <span className="kbd">m</span> on a sentence to turn it into a card.
        </p>
      </header>

      {needsBaseline && (
        <div className="mb-5">
          <Baseline
            onDone={() => {
              setNeedsBaseline(false);
              reload();
            }}
          />
        </div>
      )}

      <div className="mb-3 flex items-center gap-2">
        <nav className="flex gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1">
          {sorts.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setSort(entry.id)}
              className={`rounded-md px-3 py-1 text-2xs transition-colors ${
                sort === entry.id ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </nav>
        <button
          type="button"
          onClick={() => navigate('/read/import')}
          className="btn ml-auto text-2xs"
        >
          Paste a text <span className="kbd">i</span>
        </button>
      </div>

      {loading ? (
        <p className="px-4 py-8 text-center text-2xs text-ink-600">measuring coverage…</p>
      ) : (
        <ul className="divide-y divide-ink-800 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
          {sorted.map((row) => (
            <TextRow key={row.text.id} row={row} onOpen={open} />
          ))}
        </ul>
      )}

      <p className="mt-4 text-2xs leading-relaxed text-ink-600">
        The bar runs from 80% to 100%; the lighter band is the 95-98% window. Below it there are
        too many gaps to follow the thread, above it there is nothing new to pick up.
      </p>
    </div>
  );
}
